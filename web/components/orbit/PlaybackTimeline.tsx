import { useState } from 'react';
import { CalendarClock } from 'lucide-react';
import { HOUR } from '../../../shared/time.ts';
import type { usePlayback } from '../../hooks/usePlayback.ts';
import { Modal } from '../dialogs/Modal.tsx';
import { TimeField, readTime } from '../forms/TimeField.tsx';

export function PlaybackTimeline({
  playback,
  zone,
  stampScene,
  formatTick,
}: {
  playback: ReturnType<typeof usePlayback>;
  zone: string;
  formatTick: (time: number) => string;
  stampScene: (time: number) => string;
}) {
  const { start, end, t, seek, chooseTime } = playback;
  const [choosing, setChoosing] = useState(false);
  const [dateError, setDateError] = useState('');
  return (
    <>
      <div className="orbit-timeline">
        <button
          className="outline-btn"
          type="button"
          disabled={t <= start}
          onClick={() => seek(t - HOUR)}
          aria-label="Back one hour"
        >
          −1h
        </button>
        <div className="orbit-time-track">
          <input
            type="range"
            aria-label="Scene time"
            aria-valuetext={stampScene(t)}
            min={start}
            max={end}
            step={60000}
            value={t}
            onChange={e => seek(Number(e.target.value))}
          />
          <div className="orbit-time-limits">
            <time dateTime={new Date(start).toISOString()}>{formatTick(start)}</time>
            <time dateTime={new Date(end).toISOString()}>{formatTick(end)}</time>
          </div>
        </div>
        <button
          className="outline-btn"
          type="button"
          onClick={() => seek(t + HOUR)}
          disabled={t >= end}
          aria-label="Forward one hour"
        >
          +1h
        </button>
        <button
          className="outline-btn"
          type="button"
          onClick={() => {
            setChoosing(true);
            setDateError('');
          }}
        >
          <CalendarClock size={16} /> Choose time
        </button>
      </div>
      {choosing && (
        <Modal title="Choose scene time" close={() => setChoosing(false)}>
          <form
            className="form"
            onSubmit={e => {
              e.preventDefault();
              try {
                const chosen = readTime(new FormData(e.currentTarget), 'scene', zone);
                if (chosen !== null) {
                  chooseTime(chosen);
                  setChoosing(false);
                }
              } catch (err) {
                setDateError(err instanceof Error ? err.message : 'Choose a valid time.');
              }
            }}
          >
            <TimeField
              name="scene"
              label={'Date and time · ' + zone}
              original={t}
              zone={zone}
              min="1800-01-01T00:00"
              required
            />
            {dateError && <p role="alert">{dateError}</p>}
            <div className="dialog-actions">
              <button type="button" className="outline-btn" onClick={() => setChoosing(false)}>
                Cancel
              </button>
              <button type="submit" className="solid-btn">
                Show this time
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
