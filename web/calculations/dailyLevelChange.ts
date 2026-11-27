import { DAY, localDate } from '../../shared/time.ts';
import { nearest, type Point } from '../../shared/water.ts';
import { formTime, timeChoices } from '../formatting/time.ts';

type DailyPair = { today: Point; yesterday: Point; change: number };

export function dailyLevelChange(
  observations: Point[],
  now: number,
  zone: string,
  toleranceMinutes: number,
): DailyPair | null {
  const today = observations.findLast(p => p.t <= now);
  if (!today || localDate(today.t, zone) !== localDate(now, zone)) return null;
  // Subtract one calendar day on the station's clock, which can span 23 or 25 elapsed hours.
  const todayClock = Date.parse(formTime(today.t, zone) + 'Z');
  const priorClock = todayClock - DAY;
  const priorLocal = new Date(priorClock).toISOString().slice(0, 16);
  const choices = timeChoices(priorLocal, zone);
  // Prefer the matching offset during a repeated hour, then try the other occurrence.
  const elapsedDay = today.t - DAY;
  choices.sort((a, b) => Math.abs(a - elapsedDay) - Math.abs(b - elapsedDay));
  const tolerance = toleranceMinutes * 60_000;
  const seconds = today.t % 60_000;
  for (const minute of choices) {
    const target = minute + seconds;
    const candidates = observations.filter(p => {
      if (Math.abs(p.t - target) > tolerance) return false;
      const wall = formTime(p.t, zone);
      return (
        wall.slice(0, 10) === priorLocal.slice(0, 10) &&
        Math.abs(Date.parse(wall + 'Z') + (p.t % 60_000) - priorClock - seconds) <= tolerance
      );
    });
    const yesterday = nearest(candidates, target, tolerance);
    if (yesterday) return { today, yesterday, change: today.v - yesterday.v };
  }
  return null;
}

// The caller supplies NOAA's astronomical series for the same observation gauge and datum.
export function comparePrediction(pair: DailyPair, astronomical: Point[]) {
  const today = nearest(astronomical, pair.today.t, 0);
  const yesterday = nearest(astronomical, pair.yesterday.t, 0);
  if (!today || !yesterday) return null;
  const predicted = today.v - yesterday.v;
  const residualToday = pair.today.v - today.v;
  const residualYesterday = pair.yesterday.v - yesterday.v;
  return {
    predicted,
    residualToday,
    residualYesterday,
    remainder: residualToday - residualYesterday,
  };
}
