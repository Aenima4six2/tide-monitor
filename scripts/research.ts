import { DAY, HOUR } from '../shared/time.ts';
import type { Point } from '../shared/water.ts';
import { fitLinear, fitTide, nearest, validate } from '../server/forecasting/model.ts';
import { upstreamObserved } from '../server/providers/usgs.ts';
import { reference } from '../server/providers/noaa.ts';
import { metarArchive, mouthArchive } from '../server/providers/mesonet.ts';
import { mouthObserved } from '../server/providers/nwps.ts';

const end = process.env.RESEARCH_END ? Date.parse(process.env.RESEARCH_END) : Date.now();
const first = Date.UTC(2025, 4, 30);
const minute = 60_000;
const unique = (groups: Point[][]) =>
  [...new Map(groups.flat().map(p => [p.t, p])).values()].sort((a, b) => a.t - b.t);

const groups: Point[][] = [];
for (let t = first; t < end; t += 120 * DAY)
  groups.push(await mouthArchive(t, Math.min(t + 120 * DAY, end)));
const mouth = unique([...groups, (await mouthObserved()).filter(p => p.t <= end)]);
console.log(
  'Creek entrance observations',
  mouth.length,
  new Date(mouth[0].t).toISOString(),
  new Date(mouth.at(-1)!.t).toISOString(),
);
console.table(
  validate(mouth)?.skill.map(row => ({
    leadHours: row.lead,
    heldOut: row.count,
    MAE: row.mae.toFixed(3),
    persistence: row.persistenceMae.toFixed(3),
    tideOnly: row.tideMae.toFixed(3),
    error05: row.lowError.toFixed(3),
    error95: row.highError.toFixed(3),
    coverage: row.coverage.toFixed(3),
  })) ?? [],
);

function correlation(pairs: number[][]) {
  if (pairs.length < 50) return NaN;
  const means = [0, 1].map(i => pairs.reduce((sum, row) => sum + row[i], 0) / pairs.length);
  let covariance = 0;
  let xVariance = 0;
  let yVariance = 0;
  for (const [x, y] of pairs) {
    const dx = x - means[0];
    const dy = y - means[1];
    covariance += dx * dy;
    xVariance += dx * dx;
    yVariance += dy * dy;
  }
  return covariance / Math.sqrt(xVariance * yVariance);
}

const proxyStart = end - 56 * DAY;
const pairs = await Promise.all([
  upstreamObserved(proxyStart - DAY, end),
  (async () => {
    const chunks: Point[][] = [];
    for (let t = proxyStart - DAY; t < end; t += 26 * DAY)
      chunks.push(await reference('water_level', t, Math.min(t + 26 * DAY, end)));
    return unique(chunks);
  })(),
]);
console.table(
  pairs.map((points, index) => {
    const measure = (start: number, stop: number, shift: number) => {
      const pairs: number[][] = [];
      for (let t = start; t < stop; t += HOUR) {
        const local = nearest(mouth, t, 9 * minute);
        const candidate = nearest(points, t + shift * minute, 9 * minute);
        if (local && candidate) pairs.push([local.v, candidate.v]);
      }
      return { n: pairs.length, r: correlation(pairs) };
    };
    const split = end - 21 * DAY;
    const lags = Array.from({ length: 33 }, (_, i) => -240 + 15 * i).map(shift => ({
      shift,
      ...measure(proxyStart, split, shift),
    }));
    const best = lags.filter(row => Number.isFinite(row.r)).sort((a, b) => b.r - a.r)[0];
    const holdout = measure(split, end, best?.shift ?? 0);
    return {
      station: index ? 'Reference' : 'Upstream gauge',
      shiftMinutes: best?.shift,
      trainingR: best?.r.toFixed(3),
      holdoutR: holdout.r.toFixed(3),
      zeroLagR: measure(split, end, 0).r.toFixed(3),
      holdoutHours: holdout.n,
    };
  }),
);

const metar = await metarArchive(first, end);
const developmentEnd = end - 120 * DAY;
const baseline = fitTide(mouth.filter(p => p.t < developmentEnd - 150 * DAY));
if (!baseline) throw new Error('Missing tide baseline');
const currentWeather = (t: number) => {
  const observations = metar.filter(row => row.t > t - 24 * HOUR && row.t <= t);
  const lastSix = observations.filter(
    row => row.t > t - 6 * HOUR && row.direction != null && row.speed != null,
  );
  const pressure = observations.filter(row => row.pressure !== null && row.t > t - 2 * HOUR).at(-1);
  const prior = observations
    .filter(row => row.pressure !== null && row.t <= t - 6 * HOUR && row.t > t - 8 * HOUR)
    .at(-1);
  if (lastSix.length < 4 || pressure?.pressure == null || prior?.pressure == null) return null;
  const east =
    lastSix.reduce((sum, row) => sum + row.speed! * Math.sin((row.direction! * Math.PI) / 180), 0) /
    lastSix.length;
  const north =
    lastSix.reduce((sum, row) => sum + row.speed! * Math.cos((row.direction! * Math.PI) / 180), 0) /
    lastSix.length;
  const rain =
    observations.length >= 22 && observations.every(row => row.rain != null)
      ? observations.reduce((sum, row) => sum + row.rain!, 0)
      : null;
  return {
    terms: [
      east / 15,
      north / 15,
      (pressure.pressure - 30) * 5,
      (pressure.pressure - prior.pressure) * 10,
    ],
    rain,
  };
};
const spread = (observations: { t: number; x: number[]; y: number }[], lead: number) => {
  const train = observations.filter(row => row.t + lead * HOUR < developmentEnd);
  const test = observations.filter(row => row.t >= developmentEnd);
  const simple = fitLinear(
    train.map(row => ({ ...row, x: row.x.slice(0, 2) })),
    0.1,
  );
  const full = fitLinear(train, 0.1);
  if (!simple || !full || test.length < 30) return null;
  const mae = (predict: (x: number[]) => number) =>
    test.reduce((sum, row) => sum + Math.abs(row.y - predict(row.x)), 0) / test.length;
  return {
    lead,
    train: train.length,
    holdout: test.length,
    residualOnly: mae(x => simple(x.slice(0, 2))).toFixed(3),
    plusWeather: mae(full).toFixed(3),
  };
};
const report = [];
for (const lead of [6, 12, 24]) {
  const rows: { t: number; x: number[]; y: number; rain: number | null }[] = [];
  for (let t = developmentEnd - 150 * DAY; t + lead * HOUR < end; t += 12 * HOUR) {
    const start = nearest(mouth, t, 9 * minute);
    const target = nearest(mouth, t + lead * HOUR, 9 * minute);
    const obs = currentWeather(t);
    if (start && target && obs)
      rows.push({
        t,
        x: [1, start.v - baseline(start.t), ...obs.terms],
        y: target.v - baseline(target.t),
        rain: obs.rain,
      });
  }
  const wet = rows
    .filter(row => row.rain !== null)
    .map(row => ({ ...row, x: [...row.x, row.rain!] }));
  report.push(
    { inputs: 'wind + pressure', ...spread(rows, lead) },
    { inputs: 'wind + pressure + rain', ...spread(wet, lead) },
  );
}
console.table(report);
