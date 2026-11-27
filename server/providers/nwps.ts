import { localSources } from '../stations/local-profile.ts';
import { json, series } from './readings.ts';

export const nwps = 'https://api.water.noaa.gov/nwps/v1/gauges/';
type StageRow = { validTime: string; primary: number };
export async function nwsStage(stationId: string) {
  const feed = await json<{ primaryName: string; primaryUnits: string; data: StageRow[] }>(
    nwps + stationId + '/stageflow/observed',
  );
  if (feed.primaryUnits !== 'ft' || !feed.primaryName) return null;
  const datum =
    feed.primaryName
      .match(/\b(MHHW|MLLW|MHW|MLW|MSL|NAVD\s?88|NGVD\s?29)\b/i)?.[1]
      .toUpperCase()
      .replace(/\s/g, '') ?? 'gauge datum';
  return {
    datum,
    points: series(
      feed.data,
      row => Date.parse(row.validTime),
      row => row.primary,
    ),
  };
}

export async function mouthObserved() {
  const stage = await nwsStage(localSources().site.stationId);
  if (stage?.datum !== 'MHHW') throw new Error('Unexpected creek gauge units or datum');
  return stage.points;
}

export async function crests() {
  const result = await json<{
    flood: { crests: { historic: { stage: number; occurredTime: string; olddatum: boolean }[] } };
  }>(nwps + localSources().site.stationId);
  return series(
    result.flood.crests.historic.filter(row => !row.olddatum),
    row => Date.parse(row.occurredTime),
    row => row.stage,
  );
}
