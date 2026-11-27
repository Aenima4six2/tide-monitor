import { Crosshair, FastForward, Pause, Radio } from 'lucide-react';
import { playbackSpeeds, usePlayback } from '../../hooks/usePlayback.ts';

export function PlaybackControls({
  playback,
  stampScene,
  faceStation,
}: {
  playback: ReturnType<typeof usePlayback>;
  stampScene: (t: number) => string;
  faceStation: () => void;
}) {
  const { t, end, goLive, mode, speed, changeSpeed, togglePlayback } = playback;
  const live = mode === 'live';
  return (
    <div className="orbit-toolbar">
      <div className="segmented" aria-label="Simulation time">
        <button
          type="button"
          className={live ? 'selected' : ''}
          aria-pressed={live}
          onClick={goLive}
        >
          <Radio size={15} /> Live
        </button>
        <button
          type="button"
          className={mode === 'playing' ? 'selected' : ''}
          aria-pressed={mode === 'playing'}
          disabled={t >= end}
          onClick={togglePlayback}
        >
          {mode === 'playing' ? (
            <>
              <Pause size={15} /> Pause
            </>
          ) : (
            <>
              <FastForward size={15} /> Time lapse
            </>
          )}
        </button>
      </div>
      <label className="orbit-speed">
        Playback speed
        <select value={speed.rate} onChange={e => changeSpeed(Number(e.target.value))}>
          {playbackSpeeds.map(option => (
            <option key={option.rate} value={option.rate}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <span className="orbit-time">
        {mode === 'playing' ? speed.label + ' · ' : ''}
        {stampScene(t)}
      </span>
      <button type="button" onClick={faceStation}>
        <Crosshair size={15} /> Face station
      </button>
    </div>
  );
}
