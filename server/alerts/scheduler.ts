import { maintainRetention } from '../storage/retention.ts';
import { personalized, refresh } from '../monitoring/local.ts';
import { sendAlerts, sendStationAlerts } from './discord.ts';
import { publish } from '../events.ts';
import { accounts } from '../accounts.ts';
import { withLocalSite } from '../stations/local-profile.ts';
import { selectedSite } from '../stations/catalog.ts';
import { stationDashboard } from '../monitoring/station.ts';

let ticking = false;
export async function checkAlerts() {
  if (ticking) return;
  ticking = true;
  try {
    maintainRetention();
    const results = await Promise.allSettled(
      accounts.map(async account => {
        const site = selectedSite(account.id);
        if (!site) return;
        if (site.product === 'local') {
          await withLocalSite(account.id, site, async () => {
            const data = await refresh(account.id);
            publish(account.id, 'dashboard');
            await sendAlerts(personalized(data, account.id), account, site);
          });
        } else {
          const data = await stationDashboard(site, account.id);
          publish(account.id, 'dashboard');
          await sendStationAlerts(data, account);
        }
      }),
    );
    for (const result of results)
      if (result.status === 'rejected')
        console.error('Station refresh failed:', result.reason?.message);
  } catch (error) {
    console.error('Monitor refresh failed:', error instanceof Error ? error.message : error);
  } finally {
    ticking = false;
  }
}
