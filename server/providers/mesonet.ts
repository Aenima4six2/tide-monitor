import { localSources } from '../stations/local-profile.ts';
import { numeric, series, utc, dateUTC } from './readings.ts';

function archiveDates(start: number, end: number) {
  const [year1, month1, day1] = dateUTC(start).split('-');
  const [year2, month2, day2] = dateUTC(end).split('-');
  return { year1, month1, day1, year2, month2, day2 };
}

async function csv(url: string) {
  const result = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!result.ok) throw new Error(`Archive HTTP ${result.status}`);
  return (await result.text())
    .trim()
    .split(/\r?\n/)
    .map(line => line.split(','));
}

export async function mouthArchive(start: number, end: number) {
  const station = localSources().site.stationId;
  const params = new URLSearchParams({
    station,
    kind: 'obs',
    fmt: 'csv',
    tz: 'UTC',
    sts: new Date(start).toISOString(),
    ets: new Date(end).toISOString(),
  });
  const [header, ...rows] = await csv(
    'https://mesonet.agron.iastate.edu/cgi-bin/request/hml.py?' + params,
  );
  if (header.join(',') === 'station,valid,label,value' && !rows.length) return [];
  if (header[0] !== 'station' || header[1] !== 'valid[UTC]')
    throw new Error('Unexpected HML archive format');
  const column = header.findIndex(value => /\bMHHW\b.*\[ft\]$/i.test(value));
  if (column < 0) return [];
  return series(
    rows.filter(row => row[0] === station),
    row => utc(row[1]),
    row => row[column],
  ).filter(point => point.t >= start && point.t < end);
}

export type Metar = {
  t: number;
  direction: number | null;
  speed: number | null;
  pressure: number | null;
  rain: number | null;
};
export async function metarArchive(start: number, end: number) {
  const params = new URLSearchParams({
    station: localSources().weather.slice(1),
    format: 'onlycomma',
    missing: 'empty',
    trace: '0.0001',
    report_type: '3',
    tz: 'Etc/UTC',
    ...archiveDates(start, end),
  });
  for (const field of ['drct', 'sknt', 'alti', 'p01i']) params.append('data', field);
  const [header, ...rows] = await csv(
    'https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?' + params,
  );
  if (header.join(',') !== 'station,valid,drct,sknt,alti,p01i')
    throw new Error('Unexpected ASOS archive format');
  return rows
    .filter(row => row[0] === localSources().weather.slice(1))
    .map(row => ({
      t: utc(row[1]),
      direction: numeric(row[2]),
      speed: numeric(row[3]),
      pressure: numeric(row[4]),
      rain: numeric(row[5]),
    }))
    .filter(row => Number.isFinite(row.t))
    .sort((a, b) => a.t - b.t);
}
