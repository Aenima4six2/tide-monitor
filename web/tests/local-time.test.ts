import assert from 'node:assert/strict';
import { test } from 'node:test';
import { timeChoices } from '../formatting/time.ts';

test('station-local observation times handle skipped and repeated daylight-saving hours', () => {
  assert.deepEqual(timeChoices('2026-03-08T02:30', 'America/New_York'), []);
  assert.deepEqual(timeChoices('2026-11-01T01:30', 'America/New_York'), [
    Date.parse('2026-11-01T05:30:00Z'),
    Date.parse('2026-11-01T06:30:00Z'),
  ]);
  assert.deepEqual(timeChoices('2026-11-01T01:30', 'America/Los_Angeles'), [
    Date.parse('2026-11-01T08:30:00Z'),
    Date.parse('2026-11-01T09:30:00Z'),
  ]);
  assert.deepEqual(timeChoices('2026-11-01T01:30', 'Pacific/Honolulu'), [
    Date.parse('2026-11-01T11:30:00Z'),
  ]);
});
