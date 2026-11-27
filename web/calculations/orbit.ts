import {
  Body,
  GeoVector,
  HelioVector,
  Illumination,
  KM_PER_AU,
  MoonPhase,
  RotateVector,
  Rotation_EQJ_EQD,
  SiderealTime,
} from 'astronomy-engine';

export type Vec = { x: number; y: number; z: number };
export const rad = Math.PI / 180;
export const dot = (a: Vec, b: Vec) => a.x * b.x + a.y * b.y + a.z * b.z;
export const scale = (a: Vec, k: number): Vec => ({ x: a.x * k, y: a.y * k, z: a.z * k });
export const add = (a: Vec, b: Vec): Vec => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const cross = (a: Vec, b: Vec): Vec => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
const unit = (a: Vec) => scale(a, 1 / Math.hypot(a.x, a.y, a.z));
export function spherical(lon: number, lat: number): Vec {
  return { x: Math.cos(lat) * Math.cos(lon), y: Math.cos(lat) * Math.sin(lon), z: Math.sin(lat) };
}

// Schematic display scales keep the globe, station and lunar orbit legible together.
export const au = 4;
export const meanLunarDistance = 1.65;
export const earthRadius = 0.74;

export function earthOrbitForYear(year: number) {
  const start = Date.UTC(year, 0, 1);
  const span = Date.UTC(year + 1, 0, 1) - start;
  return Array.from({ length: 97 }, (_, i) =>
    HelioVector(Body.Earth, new Date(start + (span * i) / 96)),
  );
}

export function tideFieldAt(date: Date, rotation = Rotation_EQJ_EQD(date)) {
  const sun = RotateVector(rotation, GeoVector(Body.Sun, date, true));
  const moon = RotateVector(rotation, GeoVector(Body.Moon, date, true));
  const moonKm = moon.Length() * KM_PER_AU;
  return {
    solar: unit(sun),
    lunar: unit(moon),
    moonKm,
    sidereal: SiderealTime(date) * 15 * rad,
    solarForce: 0.46 / sun.Length() ** 3,
    lunarForce: (384400 / moonKm) ** 3,
  };
}
export type TideField = ReturnType<typeof tideFieldAt>;
export function oceanFieldAt(t: number, lagHours: number, current: TideField): TideField {
  if (lagHours === 0) return current;
  const earlier = tideFieldAt(new Date(t - lagHours * 3_600_000));
  // Carry the earlier forcing at each geographic longitude forward with the rotating Earth.
  const spin = current.sidereal - earlier.sidereal;
  const rotate = (v: Vec) => ({
    x: v.x * Math.cos(spin) - v.y * Math.sin(spin),
    y: v.x * Math.sin(spin) + v.y * Math.cos(spin),
    z: v.z,
  });
  return {
    ...earlier,
    sidereal: current.sidereal,
    lunar: rotate(earlier.lunar),
    solar: rotate(earlier.solar),
  };
}
export function skyAt(t: number) {
  const date = new Date(t),
    rotation = Rotation_EQJ_EQD(date);
  const field = tideFieldAt(date, rotation);
  return {
    ...field,
    rotation,
    earthPosition: scale(RotateVector(rotation, HelioVector(Body.Earth, date)), au),
    angle: Math.acos(Math.min(1, Math.max(-1, dot(field.solar, field.lunar)))) / rad,
    phase: MoonPhase(date),
    lit: Illumination(Body.Moon, date).phase_fraction,
    // Four days of geocentric positions, all in this frame's axes.
    moonTrail: Array.from({ length: 8 }, (_, i) =>
      scale(
        RotateVector(rotation, GeoVector(Body.Moon, new Date(t - (8 - i) * 43_200_000), true)),
        (meanLunarDistance * KM_PER_AU) / 384400,
      ),
    ),
  };
}
export type Sky = ReturnType<typeof skyAt>;
export type TideSource = 'combined' | 'lunar' | 'solar';
export type StationLevels = { level: number | null; high: number | null };

// Fixed across stations and dates. Compress the extremes so signed gauge heights stay in view.
export const staffFraction = (feet: number) => 0.5 + Math.atan(feet / 2) / Math.PI;
// Equilibrium displacement in units of the mean lunar tide-generating potential.
export function equilibriumTide(normal: Vec, sky: TideField, source: TideSource) {
  const lunar =
    source === 'solar' ? 0 : (sky.lunarForce * (3 * dot(normal, sky.lunar) ** 2 - 1)) / 2;
  const solar =
    source === 'lunar' ? 0 : (sky.solarForce * (3 * dot(normal, sky.solar) ** 2 - 1)) / 2;
  return lunar + solar;
}

export function stationTide(
  sky: TideField,
  site: { latitude: number; longitude: number },
  source: TideSource,
) {
  return equilibriumTide(
    spherical(sky.sidereal + site.longitude * rad, site.latitude * rad),
    sky,
    source,
  );
}
export function tideProfile(
  sky: Sky,
  site: { latitude: number; longitude: number },
  source: TideSource,
) {
  return Array.from({ length: 121 }, (_, i) => {
    const angle = ((i - 60) * Math.PI) / 60;
    const normal = spherical(sky.sidereal + site.longitude * rad + angle, site.latitude * rad);
    const level = equilibriumTide(normal, sky, source);
    return { angle, level };
  });
}
