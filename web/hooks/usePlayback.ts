import { useEffect, useRef, useState } from 'react';
import { DAY } from '../../shared/time.ts';

const defaultPlaybackSpeed = { rate: 3600, label: '1 hour per second' };
export const playbackSpeeds = [
  { rate: 1, label: 'Real time' },
  { rate: 60, label: '1 minute per second' },
  { rate: 900, label: '15 minutes per second' },
  defaultPlaybackSpeed,
  { rate: 21600, label: '6 hours per second' },
];
function playbackTime(origin: { time: number; wall: number; rate: number }, wall: number) {
  return origin.time + (wall - origin.wall) * origin.rate;
}
export function usePlayback() {
  const [t, setTime] = useState(Date.now);
  const [mode, setMode] = useState<'live' | 'paused' | 'playing'>('live');
  const [speed, setSpeed] = useState(defaultPlaybackSpeed);
  const playFrom = useRef({ time: t, wall: 0, rate: speed.rate });
  const [anchor, setAnchor] = useState(() => Math.floor(t / 60000) * 60000);
  const start = anchor - DAY,
    end = anchor + DAY;
  useEffect(() => {
    if (mode === 'paused') return;
    const tick = () => {
      const now = Date.now();
      if (mode === 'live') {
        if (now >= end || now < start) setAnchor(Math.floor(now / 60000) * 60000);
        setTime(now);
      } else {
        const nextTime = playbackTime(playFrom.current, performance.now());
        setTime(Math.min(end, nextTime));
        if (nextTime >= end) setMode('paused');
      }
    };
    tick();
    const timer = setInterval(tick, mode === 'playing' ? 100 : 1000);
    return () => clearInterval(timer);
  }, [mode, start, end]);
  function changeSpeed(rate: number) {
    const next = playbackSpeeds.find(option => option.rate === rate)!;
    if (mode === 'playing') {
      const wall = performance.now();
      const time = Math.min(end, playbackTime(playFrom.current, wall));
      playFrom.current = { time, wall, rate };
      setTime(time);
      if (time >= end) setMode('paused');
    }
    setSpeed(next);
  }
  function seek(time: number) {
    setMode('paused');
    setTime(Math.max(start, Math.min(time, end)));
  }
  function chooseTime(time: number) {
    setMode('paused');
    setAnchor(Math.floor(time / 60000) * 60000);
    setTime(time);
  }
  function goLive() {
    const now = Date.now();
    setMode('live');
    setTime(now);
    setAnchor(Math.floor(now / 60000) * 60000);
  }
  function togglePlayback() {
    if (mode === 'playing') seek(playbackTime(playFrom.current, performance.now()));
    else {
      playFrom.current = { time: t, wall: performance.now(), rate: speed.rate };
      setMode('playing');
    }
  }
  return { t, mode, speed, start, end, changeSpeed, goLive, seek, chooseTime, togglePlayback };
}
