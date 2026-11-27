import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DAY, HOUR } from '../../shared/time.ts';
import type { Point } from '../../shared/water.ts';
import type { Report } from '../../shared/reports.ts';
import { propertyRecovery } from './property.ts';

test('a site dry-time adjustment requires independently timed earlier recoveries', () => {
  const first = Date.UTC(2026, 0, 1);
  const water: Point[] = [];
  const reports: Omit<Report, 'gauge'>[] = [];
  for (let i = 0; i < 18; i++) {
    const peak = first + i * DAY;
    const dry = peak + 2 * HOUR;
    reports.unshift({
      id: String(i),
      t: peak,
      degree: 'partial',
      depth: null,
      onset: null,
      peak,
      dry,
      notes: '',
      photo: false,
    });
    for (let minute = 0; minute <= 180; minute += 6)
      water.push({ t: peak + minute * 60_000, v: minute < 60 ? 1.1 : 0.9 });
  }
  const now = first + 20 * DAY;
  const window = {
    onset: null,
    peak: { t: now + HOUR, v: 1.1 },
    end: now + 2 * HOUR,
    possibleStart: null,
    possibleEnd: null,
  };
  assert.equal(propertyRecovery(reports.slice(0, 17), water, 1, window, now), null);
  assert.equal(propertyRecovery(reports, water, 1, window, now)?.t, now + 3 * HOUR);
});
