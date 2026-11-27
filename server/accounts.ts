import { createHash, timingSafeEqual } from 'node:crypto';

export type Account = { id: string; webhook?: string };
const digest = (value: string) => createHash('sha256').update(value).digest();
const entries: { account: Account; credentials: Buffer }[] = [];
const owner = process.env.APP_USER || 'tides';
const primary: Account = { id: 'primary', webhook: process.env.DISCORD_WEBHOOK_URL };
if (process.env.APP_PASSWORD)
  entries.push({ account: primary, credentials: digest(`${owner}:${process.env.APP_PASSWORD}`) });
if (process.env.APP_ACCOUNTS_JSON) {
  const extra = JSON.parse(process.env.APP_ACCOUNTS_JSON) as Record<
    string,
    { password: string; discordWebhook?: string }
  >;
  for (const [user, profile] of Object.entries(extra)) {
    if (
      user === owner ||
      !/^[a-zA-Z0-9_.-]{1,40}$/.test(user) ||
      typeof profile.password !== 'string' ||
      !profile.password
    ) {
      throw new Error('Each additional account needs a unique username and password');
    }
    entries.push({
      account: { id: 'user-' + user, webhook: profile.discordWebhook },
      credentials: digest(`${user}:${profile.password}`),
    });
  }
}
export const authEnabled = entries.length > 0;
export const accounts = entries.length ? entries.map(entry => entry.account) : [primary];

export function authenticate(header: string): Account | null {
  if (!authEnabled) return primary;
  if (!header.startsWith('Basic ')) return null;
  const key = digest(Buffer.from(header.slice(6), 'base64').toString('utf8'));
  return entries.find(entry => timingSafeEqual(key, entry.credentials))?.account ?? null;
}
