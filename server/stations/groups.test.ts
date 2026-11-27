import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

// Boot twice so the second process has only the user's saved group and its database.
test('preserves deployment archive keys across edits and restarts, isolating simultaneous account feeds', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tide-station-group-'));
  const profile = {
    name: 'Harbor',
    region: 'Test',
    stage: 'TST01',
    usgs: '00000001',
    reference: '0000001',
    tides: '0000002',
    weather: 'KTST',
    latitude: 40,
    longitude: -74,
    legacySiteId: 'prior-harbor',
  };
  const boot = (config: string, script: string) =>
    execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      env: { ...process.env, DATA_DIR: dir, LOCAL_STATIONS_JSON: config },
      encoding: 'utf8',
    });
  try {
    const key = boot(
      JSON.stringify(profile),
      `
      import {localProfile,localKey} from './server/stations/local-profile.ts';
      import {saveGroup} from './server/storage/station-groups.ts';
      const site=structuredClone(localProfile.site);
      site.sources.weather='KALT';
      site.sourceRevision='edited';
      saveGroup('primary',site);
      process.stdout.write(localKey('mouth'));
    `,
    );
    const result = boot(
      '',
      `
      import {selectedSite} from './server/stations/catalog.ts';
      import {withLocalSite,localKey,localSources} from './server/stations/local-profile.ts';
      const saved=selectedSite('primary'), other=structuredClone(saved);
      other.sources.weather='KNEW';
      const contexts=await Promise.all([['primary',saved],['other',other]].map(([owner,site])=>withLocalSite(owner,site,async()=>{
        await new Promise(resolve=>setImmediate(resolve));
        return [localKey('mouth'),localKey('upstream'),localKey('weather'),localSources().weather];
      })));
      console.log(JSON.stringify(contexts));
    `,
    );
    const [owner, guest] = JSON.parse(result);
    assert.equal(owner[0], key);
    assert.equal(owner[1], key.replace(/mouth$/, 'upstream'));
    assert.equal(guest[0], owner[0]);
    assert.notEqual(guest[2], owner[2]);
    assert.equal(owner[3], 'KALT');
    assert.equal(guest[3], 'KNEW');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
