import type { Station, Site } from './stations.ts';
import type { Point, Tide, BandPoint, Feed, Advisory, Weather, Accuracy, Window } from './water.ts';
import type { WaterReference, Report } from './reports.ts';
import type { Settings } from './settings.ts';

export type TideCoverage = { start: number; end: number };

export type Dashboard = {
  now: number;
  levels: Record<Station, Point[]>;
  tides: Tide[];
  tideCoverage?: TideCoverage;
  referenceTide: Point[];
  referenceModel: Point[];
  localTide: Point[];
  forecast: BandPoint[];
  skill: Accuracy[];
  window: Window | null;
  property: {
    probability: number;
    samples: number;
    tested: number;
    brier: number;
    baseBrier: number;
  } | null;
  recovery: { t: number; early: number; late: number; samples: number; maeMinutes: number } | null;
  percentile: { rank: number; n: number; peak: number; station: 'mouth'; t: number } | null;
  residual: { point: Point; hours: number } | null;
  weather: Weather | null;
  flow: Point | null;
  alerts: Advisory[];
  feeds: Record<string, Feed>;
  settings: Settings;
};
export type History = {
  monthly: { month: string; v: number; high: number | null }[];
  upstream: { month: string; v: number; days: number }[];
  mouth: { day: string; peak: number; mean: number }[];
  crests: Point[];
  reports: Report[];
  references: WaterReference[];
  discordConfigured: boolean;
};
export type StationDashboard = {
  site: Site;
  now: number;
  observed: Point[];
  tides: Tide[];
  tideCoverage?: TideCoverage;
  astronomical: Point[];
  modeled: Point[];
  settings: Settings;
  alerts: Advisory[];
  feeds: Record<string, Feed>;
};
export type ArchiveReading = Point & { breakBefore?: true };
export type ObservedYear = { start: number; end: number; points: ArchiveReading[] };
export type RecentDay = { t: number; v: number; high: number | null };
export type StationHistory = {
  recent?: Partial<Record<'mouth' | 'reference' | 'upstream' | 'station', RecentDay[]>>;
  history: History;
  monthly: { month: string; v: number; high: number | null; days?: number }[];
};

export type SceneDay = {
  site: string;
  day: number;
  observed: Point[];
  tides: Tide[];
  astronomical: Point[];
  retry?: boolean;
};

export type DashboardResponse =
  | { site: Site; local: Dashboard; station?: never }
  | { site: Site; station: StationDashboard; local?: never };
export type HistoryResponse = StationHistory & { site: Site };
