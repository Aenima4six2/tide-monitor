import { defaultSettings } from '../../shared/settings.ts';
import type { Settings } from '../../shared/settings.ts';
import type { Site } from '../../shared/stations.ts';
import { db, legacySite } from './database.ts';
import { changeRetention, compactHistory, retentionMonths } from './retention.ts';
import { cached, cache } from './cache.ts';

const configKey = (owner: string, site: string) => `settings/${owner}/${site}`;
export const settings = (owner: string, site: string) =>
  cached<Settings>(configKey(owner, site))?.value ??
  (owner === 'primary' && site === legacySite ? cached<Settings>('settings')?.value : undefined) ??
  defaultSettings;
const webhookKey = (owner: string) => 'discord-webhook/' + owner;
export const storedWebhook = (owner: string) => cached<string | null>(webhookKey(owner))?.value;

export function saveSettings(
  owner: string,
  site: string,
  value: Settings,
  webhook?: string | null,
  months?: number,
) {
  const previous = retentionMonths();
  db.exec('BEGIN');
  try {
    if (webhook !== undefined) cache(webhookKey(owner), webhook);
    cache(configKey(owner, site), value);
    if (months !== undefined) changeRetention(months);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  if (months && months !== previous) compactHistory();
}

export const currentSite = (owner: string) => cached<Site>('currentSite/' + owner)?.value ?? null;
export const saveSite = (owner: string, site: Site) => cache('currentSite/' + owner, site);
