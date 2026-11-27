import { RotateVector } from 'astronomy-engine';
import type { Vec, TideField, Sky, TideSource, StationLevels } from '../calculations/orbit.ts';
import {
  rad,
  dot,
  scale,
  add,
  cross,
  spherical,
  au,
  meanLunarDistance,
  earthRadius,
  earthOrbitForYear,
  staffFraction,
  equilibriumTide,
} from '../calculations/orbit.ts';

const highColor = [77, 237, 190] as const;
const lowColor = [76, 97, 140] as const;
const oceanColor = [183, 224, 250] as const;
const oceanOpacity = 0.25;
const tideStrength = (level: number) => Math.min(1, Math.abs(level) / 1.45);

export type Texture = Pick<ImageData, 'width' | 'height' | 'data'>;
const longitudeCount = 180;
function oceanPixel(mask: Texture, u: number, v: number) {
  const x = Math.floor((u - Math.floor(u)) * mask.width);
  const y = Math.max(0, Math.min(mask.height - 1, Math.floor(v * mask.height)));
  return mask.data[(y * mask.width + x) * 4] > 127;
}
function buildOceanGrid(mask: Texture) {
  const latCount = longitudeCount / 2;
  const normals: Vec[] = [],
    cells: number[][] = [];
  for (let j = 0; j <= latCount; j++) {
    for (let i = 0; i < longitudeCount; i++) {
      normals.push(
        spherical((i / longitudeCount - 0.5) * 2 * Math.PI, (j / latCount - 0.5) * Math.PI),
      );
      if (j === latCount) continue;
      // Reject mixed shoreline cells; the 2-degree mesh is an open-ocean illustration.
      const ocean = [0, 0.5, 1].every(dy =>
        [0, 0.5, 1].every(dx =>
          oceanPixel(mask, (i + dx) / longitudeCount, 1 - (j + dy) / latCount),
        ),
      );
      if (!ocean) continue;
      const a = j * longitudeCount + i,
        b = j * longitudeCount + ((i + 1) % longitudeCount);
      cells.push([a, b, b + longitudeCount, a + longitudeCount]);
    }
  }
  const vertices = normals.map(normal => ({ normal, world: { ...normal }, scale: 1, x: 0, y: 0 }));
  return { vertices, cells, field: null as TideField | null, source: null as TideSource | null };
}
const oceanGrids = new WeakMap<Texture, ReturnType<typeof buildOceanGrid>>();

function tideShell(
  sky: TideField,
  mask: Texture,
  source: TideSource,
  right: Vec,
  up: Vec,
  radius: number,
) {
  let grid = oceanGrids.get(mask);
  if (!grid) {
    grid = buildOceanGrid(mask);
    oceanGrids.set(mask, grid);
  }
  const { vertices } = grid;
  if (grid.field !== sky || grid.source !== source) {
    const cos = Math.cos(sky.sidereal),
      sin = Math.sin(sky.sidereal);
    for (const vertex of vertices) {
      const { normal: p, world } = vertex;
      world.x = cos * p.x - sin * p.y;
      world.y = sin * p.x + cos * p.y;
      vertex.scale = 1 + 0.06 * Math.max(0, equilibriumTide(world, sky, source));
    }
    grid.field = sky;
    grid.source = source;
  }
  for (const v of vertices) {
    const r = radius * v.scale;
    v.x = r * dot(v.world, right);
    v.y = -r * dot(v.world, up);
  }
  const surface = new Path2D();
  for (const corners of grid.cells) {
    const a = vertices[corners[0]],
      b = vertices[corners[1]],
      c = vertices[corners[2]],
      d = vertices[corners[3]];
    if (a.scale === 1 && b.scale === 1 && c.scale === 1 && d.scale === 1) continue;
    // fill() closes each quad and paints the union of both hemispheres once behind Earth.
    const clockwise = (c.x - a.x) * (d.y - b.y) - (c.y - a.y) * (d.x - b.x) > 0;
    const first = clockwise ? d : b;
    const last = clockwise ? b : d;
    surface.moveTo(a.x, a.y);
    surface.lineTo(first.x, first.y);
    surface.lineTo(c.x, c.y);
    surface.lineTo(last.x, last.y);
  }
  return surface;
}
type GlobeSurface = { ctx: CanvasRenderingContext2D; pixels: ImageData };
const earthSurfaces = new WeakMap<HTMLCanvasElement, GlobeSurface>();
const moonSurfaces = new WeakMap<HTMLCanvasElement, GlobeSurface>();

export function renderOrbit(
  canvas: HTMLCanvasElement,
  rect: DOMRect,
  box: DOMRect,
  sky: Sky,
  ocean: TideField,
  earthOrbit: ReturnType<typeof earthOrbitForYear>,
  view: { az: number; el: number },
  maps: Texture[],
  site: { latitude: number; longitude: number },
  tideSource: TideSource | null,
  zoom: number,
  zoomFocus: Vec,
  stationLevels: StationLevels | null,
) {
  const { width: w, height: h } = rect;
  if (!w || !h) return;
  const pixel = Math.min(devicePixelRatio, 1.6);
  const width = Math.round(w * pixel),
    height = Math.round(h * pixel);
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.setTransform(pixel, 0, 0, pixel, 0, 0);
  const cx = w * (w < 600 ? 0.5 : 0.56),
    cy = h * (w < 600 ? 0.7 : 0.5);
  const forward = spherical(view.az, view.el),
    right = spherical(view.az + Math.PI / 2, 0),
    up = cross(forward, right);
  const orbit = earthOrbit.map(v => scale(RotateVector(sky.rotation, v), au));
  // Fit a full year and the Moon's orbit. The camera keeps the same scale through playback.
  const reach = meanLunarDistance * 1.08 + 0.28;
  const halfWidth = Math.max(...orbit.map(v => Math.abs(dot(v, right)))) + reach;
  const halfHeight = Math.max(...orbit.map(v => Math.abs(dot(v, up)))) + reach;
  const radius =
    zoom * Math.max(1, Math.min((w - cx - 16) / halfWidth, (h - cy - 22) / halfHeight));
  // Magnify around the Earth position captured at zoom-in; time alone never pans the camera.
  const offset = Math.max(0, (zoom - 1) / zoom) * radius;
  const project = (v: Vec) => ({
    x: cx + dot(v, right) * radius - dot(zoomFocus, right) * offset,
    y: cy - dot(v, up) * radius + dot(zoomFocus, up) * offset,
    z: dot(v, forward),
  });
  const origin = { x: 0, y: 0, z: 0 };
  const earthPos = sky.earthPosition;
  const stationLongitude = sky.sidereal + site.longitude * rad;
  const normal = spherical(stationLongitude, site.latitude * rad);
  const earthCenter = project(earthPos);
  const lunarRadius = (meanLunarDistance * sky.moonKm) / 384400;
  const moonPos = add(earthPos, scale(sky.lunar, lunarRadius));
  const moon = project(moonPos),
    sun = project(origin);
  function path(points: Vec[], color: string, width: number, localOrigin = origin) {
    ctx.beginPath();
    let pen = false;
    for (const v of points) {
      const p = project(add(localOrigin, v));
      if (pen) ctx.lineTo(p.x, p.y);
      else ctx.moveTo(p.x, p.y);
      pen = true;
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  // Orthographic inverse projection gives each visible surface pixel a world-space normal.
  function globe(
    x: number,
    y: number,
    r: number,
    map: Texture | undefined,
    rotation: number,
    isEarth: boolean,
  ) {
    const size = Math.min(576, Math.ceil(2 * r * pixel));
    const buffers = isEarth ? earthSurfaces : moonSurfaces;
    let buffer = buffers.get(canvas);
    if (buffer?.pixels.width !== size) {
      const surface = buffer?.ctx.canvas ?? document.createElement('canvas');
      surface.width = surface.height = size;
      const ctx = surface.getContext('2d')!;
      buffer = { ctx, pixels: ctx.createImageData(size, size) };
      buffers.set(canvas, buffer);
    }
    const { ctx: sc, pixels } = buffer;
    const rgba = pixels.data;
    const normal = { x: 0, y: 0, z: 0 };
    for (let j = 0; j < size; j++) {
      const b = 1 - (2 * (j + 0.5)) / size;
      for (let i = 0; i < size; i++) {
        const a = (2 * (i + 0.5)) / size - 1;
        const depth = 1 - a * a - b * b;
        if (depth <= 0) continue;
        const c = Math.sqrt(depth);
        const nx = right.x * a + up.x * b + forward.x * c,
          ny = right.y * a + up.y * b + forward.y * c,
          nz = right.z * a + up.z * b + forward.z * c;
        const light =
          0.24 + 0.85 * Math.max(0, nx * sky.solar.x + ny * sky.solar.y + nz * sky.solar.z);
        const u = (Math.atan2(ny, nx) - rotation) / (2 * Math.PI) + 0.5;
        const v = 0.5 - Math.asin(Math.max(-1, Math.min(1, nz))) / Math.PI;
        const k = map
          ? 4 *
            (Math.min(map.height - 1, Math.floor(v * map.height)) * map.width +
              Math.floor((u - Math.floor(u)) * map.width))
          : 0;
        const idx = 4 * (j * size + i);
        rgba[idx] = (map?.data[k] ?? (isEarth ? 42 : 185)) * light;
        rgba[idx + 1] = (map?.data[k + 1] ?? (isEarth ? 110 : 185)) * light;
        rgba[idx + 2] = (map?.data[k + 2] ?? (isEarth ? 164 : 185)) * light;
        if (isEarth && tideSource) {
          normal.x = nx;
          normal.y = ny;
          normal.z = nz;
          const tide = equilibriumTide(normal, sky, tideSource);
          const color = tide >= 0 ? highColor : lowColor;
          const strength = tideStrength(tide);
          const tint = Math.min(0.74, strength * 0.9);
          for (let channel = 0; channel < 3; channel++) {
            const base = rgba[idx + channel];
            rgba[idx + channel] = base + (color[channel] - base) * tint;
          }
          if (maps[2] && oceanPixel(maps[2], u, v)) {
            const height = Math.max(
              0,
              ocean === sky ? tide : equilibriumTide(normal, ocean, tideSource),
            );
            const opacity = oceanOpacity * Math.min(1, height);
            for (let channel = 0; channel < 3; channel++) {
              const base = rgba[idx + channel];
              rgba[idx + channel] = base + (oceanColor[channel] - base) * opacity;
            }
          }
        }
        rgba[idx + 3] = 255;
      }
    }
    sc.putImageData(pixels, 0, 0);
    ctx.drawImage(sc.canvas, x - r, y - r, 2 * r, 2 * r);
  }
  function glow(x: number, y: number, r: number, stops: [number, string][]) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    stops.forEach(([k, col]) => g.addColorStop(k, col));
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  // Fixed star field provides depth cues without implying catalogued star positions.
  for (let i = 1; i <= 170; i++) {
    const fx = Math.sin(i * 32.7) * 12345,
      fy = Math.sin(i * 81.7) * 9876;
    ctx.fillStyle = i % 7 ? '#7898ba66' : '#e4effdba';
    ctx.fillRect((fx - Math.floor(fx)) * w, (fy - Math.floor(fy)) * h, i % 7 ? 1 : 1.6, 1.3);
  }
  path(orbit, '#d6aa655c', 1.3);
  path([...sky.moonTrail, scale(sky.lunar, lunarRadius)], '#8da3c48f', 1, earthPos);
  ctx.setLineDash([3, 5]);
  path([origin, earthPos], '#f9ba6966', 1);
  path([earthPos, moonPos], '#d6dded66', 1);
  ctx.setLineDash([]);
  function earth() {
    const r = radius * earthRadius;
    const shell = tideSource && maps[2] && tideShell(ocean, maps[2], tideSource, right, up, r);
    ctx.save();
    ctx.translate(earthCenter.x, earthCenter.y);
    if (shell) {
      ctx.fillStyle = `rgba(${oceanColor.join(',')}, ${oceanOpacity})`;
      ctx.fill(shell);
    }
    globe(0, 0, r, maps[0], sky.sidereal, true);
    ctx.restore();
  }
  function solar() {
    glow(sun.x, sun.y, radius * 2.2, [
      [0, '#fff9ce'],
      [0.37, '#ffda79'],
      [0.4, '#ffbd51'],
      [0.42, '#ffb54083'],
      [0.68, '#fa91352a'],
      [1, '#ed8b2900'],
    ]);
  }
  const bodies = [
    { z: earthCenter.z, draw: earth },
    { z: sun.z, draw: solar },
    {
      z: moon.z,
      draw: () =>
        globe(moon.x, moon.y, radius * 0.2, maps[1], Math.atan2(-sky.lunar.y, -sky.lunar.x), false),
    },
  ];
  bodies.sort((a, b) => a.z - b.z).forEach(body => body.draw());
  ctx.font = '600 12px system-ui';
  ctx.textAlign = 'center';
  function label(name: string, x: number, y: number, color: string) {
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#071321';
    ctx.strokeText(name, x, y);
    ctx.fillStyle = color;
    ctx.fillText(name, x, y);
  }
  label('Sun', sun.x, Math.min(h - 12, sun.y + radius + 14), '#ffe1a3');
  label('Earth', earthCenter.x, earthCenter.y + radius * earthRadius * 1.23 + 14, '#b5ffdf');
  label('Moon', moon.x, Math.min(h - 12, moon.y + radius * 0.28 + 14), '#e6e8f5');
  // A projected far-side pin would sit on the tidal colors of a different location.
  if (dot(normal, forward) < 0) return false;
  const marker = project(add(earthPos, scale(normal, earthRadius)));
  const cardX = box.left - rect.left + box.width / 2,
    cardY = box.top - rect.top + box.height / 2;
  const dx = marker.x - cardX,
    dy = marker.y - cardY;
  const edge = Math.max(1, (Math.abs(dx) * 2) / box.width, (Math.abs(dy) * 2) / box.height);
  ctx.strokeStyle = '#96f4d5';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(cardX + dx / edge, cardY + dy / edge);
  ctx.lineTo(marker.x, marker.y);
  ctx.stroke();
  ctx.setLineDash([]);
  const pinRadius = 7;
  ctx.save();
  ctx.beginPath();
  ctx.arc(marker.x, marker.y, pinRadius, 0, 2 * Math.PI);
  ctx.clip();
  ctx.fillStyle = '#0d2432';
  ctx.fillRect(marker.x - pinRadius, marker.y - pinRadius, 2 * pinRadius, 2 * pinRadius);
  const waterline = (ft: number) => marker.y + pinRadius - 2 * pinRadius * staffFraction(ft);
  if (stationLevels?.level != null) {
    ctx.fillStyle = '#70e5c6';
    ctx.fillRect(
      marker.x - pinRadius,
      waterline(stationLevels.level),
      2 * pinRadius,
      2 * pinRadius,
    );
  } else if (!stationLevels) {
    ctx.fillStyle = '#b5ffe5';
    ctx.fillRect(marker.x - 2, marker.y - 2, 4, 4);
  }
  if (stationLevels?.high != null) {
    ctx.fillStyle = '#ffcc84';
    ctx.fillRect(marker.x - pinRadius, waterline(stationLevels.high) - 0.5, 2 * pinRadius, 1);
  }
  ctx.restore();
  ctx.beginPath();
  ctx.arc(marker.x, marker.y, pinRadius, 0, 2 * Math.PI);
  ctx.strokeStyle = '#e9fff7';
  ctx.stroke();
  ctx.setLineDash([]);
  return true;
}
