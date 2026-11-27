import { DAY, ZONE } from '../../shared/time.ts';

const formats = new Map<
  string,
  { short: Intl.DateTimeFormat; dated: Intl.DateTimeFormat; form: Intl.DateTimeFormat }
>();
function inZone(timeZone: string) {
  const existing = formats.get(timeZone);
  if (existing) return existing;
  const next = {
    short: new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }),
    dated: new Intl.DateTimeFormat('en-US', {
      timeZone,
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short',
    }),
    form: new Intl.DateTimeFormat('sv-SE', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }),
  };
  formats.set(timeZone, next);
  return next;
}
export const clock = (t: number, zone = ZONE) => inZone(zone).short.format(t);
export const stamp = (t: number, zone = ZONE) => inZone(zone).dated.format(t);
export const formTime = (t: number | null | undefined, zone = ZONE) =>
  t ? inZone(zone).form.format(t).replace(' ', 'T') : '';
export function timeChoices(value: string, zone = ZONE) {
  if (!value || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return [];
  const parse = Date.parse(value + 'Z');
  if (!Number.isFinite(parse)) return [];
  const offsets = new Set(
    [-DAY, 0, DAY].map(delta => {
      const probe = parse + delta;
      return probe - Date.parse(formTime(probe, zone) + 'Z');
    }),
  );
  return [...offsets]
    .map(offset => parse + offset)
    .filter(t => formTime(t, zone) === value)
    .sort((a, b) => a - b);
}

export function age(t: number, now: number) {
  const minutes = Math.floor(Math.max(0, now - t) / 60_000);
  return minutes < 1
    ? 'Just now'
    : minutes < 60
      ? `${minutes} min ago`
      : `${Math.floor(minutes / 60)} hr ago`;
}

export function remaining(t: number, now: number) {
  const minutes = Math.max(0, Math.ceil((t - now) / 60_000));
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`;
}
