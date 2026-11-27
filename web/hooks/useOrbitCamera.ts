import { useCallback, useRef, useState } from 'react';
import type { Site } from '../../shared/stations.ts';
import { rad, type Sky } from '../calculations/orbit.ts';

export function useOrbitCamera(site: Site, sky: Sky) {
  const [zoom, setZoom] = useState(1);
  const zoomBy = useCallback(
    (factor: number) => setZoom(current => Math.min(3, Math.max(0.5, current * factor))),
    [],
  );
  const zoomFocus = useRef(sky.earthPosition);
  const initial = () => ({
    az: sky.sidereal + (site.longitude - 14) * rad,
    el: Math.min(1.48, Math.max(-1.48, (site.latitude + 14) * rad)),
  });
  const [view, setView] = useState(initial);
  const move = (az: number, el: number) => setView({ az, el: Math.min(1.52, Math.max(-1.52, el)) });
  function faceStation() {
    zoomFocus.current = sky.earthPosition;
    setView(initial());
  }
  return { zoom, resetZoom: () => setZoom(1), zoomBy, zoomFocus, view, setView, move, faceStation };
}
