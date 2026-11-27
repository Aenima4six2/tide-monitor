export const historyPeriods = [1, 3, 6, 12, 60, 0] as const;
// Keep the same UTC day of the month when possible, clamping at month end.
export function historyCutoff(months: number, now = Date.now()) {
  if (!months) return 0;
  const date = new Date(now),
    day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - months);
  const end = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, end));
  return date.getTime();
}
