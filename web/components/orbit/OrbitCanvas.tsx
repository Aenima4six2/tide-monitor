import { useState, useMemo, useRef, useEffect, useLayoutEffect, type ReactNode } from 'react';
import type { Site } from '../../../shared/stations.ts';
import {
  earthOrbitForYear,
  oceanFieldAt,
  type Sky,
  type TideSource,
  type StationLevels,
} from '../../calculations/orbit.ts';
import type { useOrbitCamera } from '../../hooks/useOrbitCamera.ts';
import { renderOrbit, type Texture } from '../../rendering/orbit.ts';
import { loadTextures } from '../../rendering/textures.ts';
import { Waves } from 'lucide-react';

export function OrbitCanvas({
  t,
  site,
  sky,
  oceanLag,
  camera,
  source,
  levels,
  children,
}: {
  t: number;
  site: Site;
  sky: Sky;
  oceanLag: number;
  camera: ReturnType<typeof useOrbitCamera>;
  source: TideSource | null;
  levels: StationLevels | null;
  children: ReactNode;
}) {
  const { zoom, zoomBy, zoomFocus, view, setView, move } = camera;
  const [maps, setMaps] = useState<Texture[]>([]);
  const [near, setNear] = useState(true);
  const ocean = useMemo(() => oceanFieldAt(t, oceanLag, sky), [t, oceanLag, sky]);
  const year = new Date(t).getUTCFullYear();
  const earthOrbit = useMemo(() => earthOrbitForYear(year), [year]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const callout = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  useEffect(() => {
    let active = true;
    void loadTextures()
      .then(images => {
        if (active) setMaps(images);
      })
      .catch(() => {
        /* Untextured spheres still show geometry and illumination. */
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    function wheel(event: WheelEvent) {
      event.preventDefault();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 250 : 1);
      zoomBy(Math.exp(-Math.max(-500, Math.min(500, delta)) * 0.002));
    }
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [zoomBy]);
  const redraw = useRef<() => void>(null);
  const drawnSizes = useRef(new Map<Element, DOMRect>());
  useLayoutEffect(() => {
    const element = canvas.current,
      card = callout.current;
    if (!element || !card) return;
    if (zoom <= 1) zoomFocus.current = sky.earthPosition;
    const draw = () => {
      const rect = element.getBoundingClientRect();
      const box = card.getBoundingClientRect();
      drawnSizes.current.set(element, rect);
      drawnSizes.current.set(card, box);
      const facing = renderOrbit(
        element,
        rect,
        box,
        sky,
        ocean,
        earthOrbit,
        view,
        maps,
        site,
        source,
        zoom,
        zoomFocus.current,
        levels,
      );
      if (facing !== undefined) setNear(facing);
    };
    redraw.current = draw;
    draw();
  }, [sky, ocean, earthOrbit, view, maps, site, source, levels, zoom, zoomFocus]);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(entries => {
      const changed = entries.some(entry => {
        const last = drawnSizes.current.get(entry.target);
        const size = entry.borderBoxSize[0];
        return !last || last.width !== size.inlineSize || last.height !== size.blockSize;
      });
      if (changed) redraw.current?.();
    });
    observer.observe(canvas.current!, { box: 'border-box' });
    observer.observe(callout.current!, { box: 'border-box' });
    return () => observer.disconnect();
  }, []);
  return (
    <div className="orbital-stage">
      <canvas
        ref={canvas}
        tabIndex={0}
        role="img"
        aria-label="Interactive 3D Earth, Moon and Sun with a line to the monitoring station"
        aria-describedby="orbit-help"
        onPointerDown={e => {
          e.currentTarget.setPointerCapture(e.pointerId);
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        }}
        onPointerMove={e => {
          const active = pointers.current;
          const prior = active.get(e.pointerId);
          if (!prior) return;
          const other = [...active].find(([id]) => id !== e.pointerId)?.[1];
          active.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (other) {
            const before = Math.hypot(prior.x - other.x, prior.y - other.y);
            const after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
            if (before > 2 && after > 2) zoomBy(after / before);
          } else {
            setView(v => ({
              az: v.az - (e.clientX - prior.x) * 0.009,
              el: Math.min(1.52, Math.max(-1.52, v.el + (e.clientY - prior.y) * 0.009)),
            }));
          }
        }}
        onLostPointerCapture={e => pointers.current.delete(e.pointerId)}
        onKeyDown={e => {
          if (['+', '=', '-'].includes(e.key)) {
            e.preventDefault();
            zoomBy(e.key === '-' ? 0.8 : 1.25);
            return;
          }
          if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
          e.preventDefault();
          move(
            view.az + (e.key === 'ArrowRight' ? 0.15 : e.key === 'ArrowLeft' ? -0.15 : 0),
            view.el + (e.key === 'ArrowUp' ? 0.15 : e.key === 'ArrowDown' ? -0.15 : 0),
          );
        }}
      />
      <div
        ref={callout}
        className="station-callout"
        aria-label="Monitoring station tidal statistics"
      >
        <small>
          <Waves size={14} /> {site.stationId} ·{' '}
          {near ? 'Near side' : 'Far side · Use Face station to see the pin'}
        </small>
        <h2>{site.name}</h2>
        {children}
      </div>
    </div>
  );
}
