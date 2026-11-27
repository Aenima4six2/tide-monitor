export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export const ZONE = 'UTC';
const calendars = new Map<string, Intl.DateTimeFormat>();
export function localDate(t: number, zone = ZONE) {
  let calendar = calendars.get(zone);
  if (!calendar) {
    calendar = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    calendars.set(zone, calendar);
  }
  return calendar.format(t);
}
