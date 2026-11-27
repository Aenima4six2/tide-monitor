import assert from 'node:assert/strict';
import test from 'node:test';
import { oceanFieldAt, rad, skyAt, stationTide, tideProfile } from '../calculations/orbit.ts';

test('Nov 26 at 11:21 EST matches JPL apparent geocentric directions and Earth rotation', () => {
  // Horizons observer tables, 2026-11-26 16:21 UT. Quantities 2 and 20 at
  // Earth center, quantity 7 at zero longitude. Angles in degrees, distances in AU.
  const sky = skyAt(Date.parse('2026-11-26T11:21:00-05:00'));
  assert.ok(Math.abs(sky.sidereal / rad - 20.7241426093 * 15) < 0.005);
  for (const [direction, ra, dec] of [
    [sky.solar, 242.446899258, -21.024173053],
    [sky.lunar, 93.872128722, 27.27375169],
  ] as const) {
    const longitude = (Math.atan2(direction.y, direction.x) / rad + 360) % 360;
    assert.ok(Math.abs(longitude - ra) < 0.005);
    assert.ok(Math.abs(Math.asin(direction.z) / rad - dec) < 0.005);
  }
  assert.ok(Math.abs(sky.moonKm - 0.00240576390136 * 149597870.7) < 25);
  assert.ok(Math.abs(sky.solarForce - 0.46 / 0.98690735268957 ** 3) < 0.00001);
});

test('each geographic location experiences the earlier forcing after the chosen ocean delay', () => {
  const time = Date.UTC(2025, 9, 9, 3),
    sky = skyAt(time);
  assert.equal(oceanFieldAt(time, 0, sky), sky);
  for (const lag of [1, 2, 6]) {
    const earlier = skyAt(time - lag * 3_600_000);
    const response = oceanFieldAt(time, lag, sky);
    for (const location of [
      { latitude: 12, longitude: -140 },
      { latitude: -35, longitude: 75 },
    ]) {
      for (const source of ['lunar', 'solar', 'combined'] as const) {
        assert.ok(
          Math.abs(
            stationTide(response, location, source) - stationTide(earlier, location, source),
          ) < 1e-10,
        );
      }
    }
  }
});

test('the station cross-section follows the same two-sided tide as the globe', () => {
  const sky = skyAt(Date.UTC(2026, 10, 26, 18));
  const station = {
    latitude: Math.asin(sky.lunar.z) / rad,
    longitude: (Math.atan2(sky.lunar.y, sky.lunar.x) - sky.sidereal) / rad,
  };
  const opposite = { latitude: -station.latitude, longitude: station.longitude + 180 };
  for (const site of [station, opposite]) {
    const lunar = stationTide(sky, site, 'lunar');
    assert.ok(Math.abs(lunar - sky.lunarForce) < 1e-10);
    const profile = tideProfile(sky, site, 'combined');
    const combined = profile[(profile.length - 1) / 2];
    assert.ok(Math.abs(combined.level - lunar - stationTide(sky, site, 'solar')) < 1e-10);
    assert.ok(combined.level > 0);
    assert.equal(combined.angle, 0);
  }
  const trough = { latitude: 0, longitude: station.longitude + 90 };
  assert.ok(stationTide(sky, trough, 'lunar') < 0);
});
