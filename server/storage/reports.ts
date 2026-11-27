import type { LogConditions, Report, WaterReference } from '../../shared/reports.ts';
import { db } from './database.ts';
import { randomUUID } from 'node:crypto';

export function waterReferences(owner: string, site: string): WaterReference[] {
  return reports(owner, site).flatMap(row =>
    row.conditions && row.degree === 'unspecified'
      ? [{ t: row.t, note: row.notes, readings: row.conditions.readings }]
      : [],
  );
}

export function reports(owner: string, site: string): Omit<Report, 'gauge'>[] {
  return (
    db
      .prepare(
        'SELECT id,t,degree,depth,onset,peak,dry,notes,conditions,mime IS NOT NULL AS photo FROM reports WHERE owner=? AND site=? ORDER BY t DESC',
      )
      .all(owner, site) as (Omit<Report, 'gauge' | 'photo' | 'conditions'> & {
      photo: 0 | 1;
      conditions: string | null;
    })[]
  ).map(row => ({
    ...row,
    conditions: row.conditions ? (JSON.parse(row.conditions) as LogConditions) : null,
    photo: Boolean(row.photo),
  }));
}

export function writeReport(
  owner: string,
  site: string,
  report: Omit<Report, 'gauge' | 'photo'>,
  photo: { mime: string; bytes: Buffer } | null,
  remove: boolean,
) {
  db.prepare(`
    INSERT INTO reports (id,t,degree,depth,onset,peak,dry,notes,mime,photo,owner,site,conditions) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT (id) DO UPDATE SET t=excluded.t,degree=excluded.degree,depth=excluded.depth,onset=excluded.onset,
      peak=excluded.peak,dry=excluded.dry,notes=excluded.notes,
      conditions=CASE WHEN reports.t=excluded.t THEN reports.conditions ELSE excluded.conditions END,
      mime=CASE WHEN ? THEN excluded.mime ELSE reports.mime END,
      photo=CASE WHEN ? THEN excluded.photo ELSE reports.photo END
  `).run(
    report.id,
    report.t,
    report.degree,
    report.depth,
    report.onset,
    report.peak,
    report.dry,
    report.notes,
    photo?.mime ?? null,
    photo?.bytes ?? null,
    owner,
    site,
    JSON.stringify(report.conditions),
    Number(Boolean(photo) || remove),
    Number(Boolean(photo) || remove),
  );
}

export function saveReference(
  owner: string,
  site: string,
  t: number,
  note: string,
  conditions: LogConditions,
) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const existing = db
      .prepare(
        "SELECT 1 FROM reports WHERE owner=? AND site=? AND t=? AND notes=? AND degree='unspecified'",
      )
      .get(owner, site, t, note);
    if (!existing)
      writeReport(
        owner,
        site,
        {
          id: randomUUID(),
          t,
          degree: 'unspecified',
          depth: null,
          onset: null,
          peak: null,
          dry: null,
          notes: note,
          conditions,
        },
        null,
        false,
      );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function storedReportTime(id: string, owner: string, site: string) {
  const row = db
    .prepare('SELECT t FROM reports WHERE id=? AND owner=? AND site=?')
    .get(id, owner, site);
  return row?.t as number | undefined;
}

export function reportPhoto(id: string, owner: string, site: string) {
  return db
    .prepare('SELECT mime,photo FROM reports WHERE id=? AND owner=? AND site=?')
    .get(id, owner, site) as { mime: string; photo: Uint8Array } | undefined;
}
