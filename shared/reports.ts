import type { Point, Weather } from './water.ts';

export type ReferenceReading = {
  station: string;
  source: string;
  datum: string;
  observed: Point | null;
  predicted: Point | null;
};
export type LogConditions = {
  readings: ReferenceReading[];
  weather?: Weather | null;
  flow?: Point | null;
};
export type WaterReference = { t: number; note: string; readings: ReferenceReading[] };
export type Report = {
  id: string;
  t: number;
  degree: 'unspecified' | 'dry' | 'edge' | 'partial' | 'extensive';
  depth: number | null;
  onset: number | null;
  peak: number | null;
  dry: number | null;
  conditions?: LogConditions | null;
  notes: string;
  photo: boolean;
  gauge: Point | null;
};
export const degrees = {
  unspecified: 'Not recorded',
  dry: 'Dry',
  edge: 'First water at the site',
  partial: 'Partly covered',
  extensive: 'Widely covered',
};
