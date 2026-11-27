import { authEnabled } from './accounts.ts';
import { checkAlerts } from './alerts/scheduler.ts';
import { app } from './app.ts';

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 8787);
const loopback = ['127.0.0.1', 'localhost', '::1'].includes(host);
const requiresAuth =
  process.env.REQUIRE_AUTH === '1' || (!loopback && process.env.REQUIRE_AUTH !== '0');
if (!authEnabled && requiresAuth) {
  throw new Error('Set APP_PASSWORD or choose shared LAN access with REQUIRE_AUTH=0');
}

app.listen(port, host, () => console.log(`Tide Monitor listening on http://${host}:${port}`));
void checkAlerts();
setInterval(checkAlerts, 60_000);
