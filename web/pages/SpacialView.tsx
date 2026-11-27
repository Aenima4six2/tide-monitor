import { useMemo, useState } from 'react';
import { ZoomIn, ZoomOut } from 'lucide-react';
import { feet } from '../formatting/measurements.ts';
import { formTime, stamp } from '../formatting/time.ts';
import { rad, skyAt } from '../calculations/orbit.ts';
import type { TideSource } from '../calculations/orbit.ts';
import {
  nextSceneTide,
  sceneTideEvents,
  sceneWater,
  stationDayHigh,
  stationPrediction,
} from '../calculations/sceneWater.ts';
import type { Dashboard, StationDashboard } from '../../shared/snapshots.ts';
import { DAY, HOUR } from '../../shared/time.ts';
import type { Site } from '../../shared/stations.ts';
import { StationStaff } from '../components/orbit/StationStaff.tsx';
import { StationBulge } from '../components/orbit/StationBulge.tsx';
import { usePlayback } from '../hooks/usePlayback.ts';
import { PlaybackControls } from '../components/orbit/PlaybackControls.tsx';

import { useSceneDay } from '../hooks/useSceneDay.ts';
import { useOrbitCamera } from '../hooks/useOrbitCamera.ts';
import { OrbitCanvas } from '../components/orbit/OrbitCanvas.tsx';
import { PlaybackTimeline } from '../components/orbit/PlaybackTimeline.tsx';
type BulgeView = 'prediction' | 'gauge' | TideSource;
export default function SpacialView({
  site,
  local,
  gauge,
}: {
  site: Site;
  local: Dashboard | null;
  gauge: StationDashboard | null;
}) {
  const playback = usePlayback();
  const { t, mode, end, seek, chooseTime } = playback;
  const [shell, setShell] = useState(true);
  const [oceanLag, setOceanLag] = useState(2);
  const hasTides = site.product === 'local' || Boolean(site.prediction);
  const [bulgeView, setBulgeView] = useState<BulgeView>(hasTides ? 'prediction' : 'gauge');
  const tideSource = bulgeView === 'prediction' || bulgeView === 'gauge' ? null : bulgeView;
  const sky = useMemo(() => skyAt(t), [t]);
  const camera = useOrbitCamera(site, sky);
  const { zoom, zoomBy } = camera;
  const live = mode === 'live';
  const { stationBlock, archiveError, failed } = useSceneDay(site, t, live);
  const block = !live ? stationBlock : null;
  const localSite = site.product === 'local';
  const now = Date.now();
  const water = sceneWater(site, local, gauge, block, t, now, live);
  const predictionEvents = localSite ? local?.tides : gauge?.tides;
  const predictionCoverage = localSite ? local?.tideCoverage : gauge?.tideCoverage;
  const turns = useMemo(
    () => sceneTideEvents(predictionEvents ?? [], stationBlock?.tides ?? [], predictionCoverage),
    [stationBlock, predictionEvents, predictionCoverage],
  );
  const date = formTime(t, site.timezone).slice(0, 10);
  const dailyHigh = useMemo(
    () => stationDayHigh(date, site.timezone, turns),
    [date, site.timezone, turns],
  );
  const prediction = stationPrediction(
    t,
    turns,
    stationBlock?.astronomical.length ? stationBlock.astronomical : (gauge?.astronomical ?? []),
  );
  const predictedView = bulgeView === 'prediction';
  const gaugeHeight =
    water.kind === 'observed' || water.kind === 'forecast' ? (water.point?.v ?? null) : null;
  const surfaceLevel = predictedView ? (prediction?.feet ?? null) : gaugeHeight;
  const surfaceHigh = predictedView ? (dailyHigh?.v ?? null) : null;
  const stationLevels = useMemo(
    () => ({ level: surfaceLevel, high: surfaceHigh }),
    [surfaceLevel, surfaceHigh],
  );
  const surfaceLabel = predictedView
    ? (prediction?.label ?? 'Station tide unavailable')
    : gaugeHeight !== null || water.kind === 'delayed'
      ? water.label
      : 'Gauge level unavailable';
  const next = nextSceneTide(t, turns);
  const tideOutlook = turns.filter(row => row.t > t && row.t <= t + DAY);
  const forecast = localSite
    ? local?.feeds.mouth.state === 'current' && local.forecast
    : gauge?.feeds.modeled.state === 'current' && gauge.modeled;
  const modeled = forecast && forecast.filter(row => row.t >= t && row.t > now && row.t <= t + DAY);
  const peak =
    modeled &&
    modeled.reduce<(typeof modeled)[number] | null>(
      (max, row) => (!max || row.v > max.v ? row : max),
      null,
    );
  const historical = !live && t < now;
  const stampScene = useMemo(
    () =>
      new Intl.DateTimeFormat('en-US', {
        timeZone: site.timezone,
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZoneName: 'short',
      }).format,
    [site.timezone],
  );
  const railLabel = useMemo(
    () =>
      new Intl.DateTimeFormat('en-US', {
        timeZone: site.timezone,
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZoneName: 'short',
      }),
    [site.timezone],
  );
  const phase = [
    'New moon',
    'Waxing crescent',
    'First quarter',
    'Waxing gibbous',
    'Full moon',
    'Waning gibbous',
    'Last quarter',
    'Waning crescent',
  ][Math.round(sky.phase / 45) % 8];
  const alignment = Math.abs(Math.cos(sky.angle * rad));
  const tendency =
    alignment > 0.87
      ? 'Spring-tide alignment'
      : alignment < 0.32
        ? 'Neap-tide alignment'
        : 'Between spring and neap';
  return (
    <section className="orbit-panel">
      <PlaybackControls
        playback={playback}
        stampScene={stampScene}
        faceStation={camera.faceStation}
      />
      <PlaybackTimeline
        playback={playback}
        stampScene={stampScene}
        zone={site.timezone}
        formatTick={railLabel.format}
      />
      <OrbitCanvas
        site={site}
        t={t}
        sky={sky}
        oceanLag={oceanLag}
        camera={camera}
        source={shell ? (tideSource ?? 'combined') : null}
        levels={shell && !tideSource ? stationLevels : null}
      >
        {shell &&
          (tideSource ? (
            <StationBulge t={t} sky={sky} site={site} source={tideSource} />
          ) : (
            <StationStaff
              levels={stationLevels}
              label={surfaceLabel}
              datum={predictedView && localSite ? 'MLLW' : site.datum}
              reference={
                predictedView
                  ? 'NOAA ' + (localSite ? site.tideStationId : site.stationId)
                  : site.stationId
              }
            />
          ))}
        <p className="orbit-level">
          {feet(water.point?.v)} <span>ft {site.datum}</span>
        </p>
        <p className="orbit-reading-kind">
          {water.point
            ? water.label
            : !live && !block && !archiveError
              ? 'Looking up station data…'
              : water.label}
        </p>
        {water.point && (
          <p>
            {stampScene(water.point.t)} ·{' '}
            {live || t <= now ? site.agency : localSite ? 'Local gauge model' : 'NOAA'}
          </p>
        )}
        {water.band && (
          <p>
            Forecast range {feet(water.band.low)} to {feet(water.band.high)} ft {site.datum}
          </p>
        )}
        {failed && !water.point && <p>Archive request failed.</p>}
        <p>
          {next
            ? `Next predicted ${next.type === 'H' ? 'high' : 'low'} · ${stamp(next.t, site.timezone)} · ${feet(next.v)} ft ${localSite ? 'MLLW · NOAA ' + site.tideStationId : site.datum}`
            : 'No tide event available near this time'}
        </p>
      </OrbitCanvas>
      <div className="orbit-controls">
        <div className="orbit-zoom" role="group" aria-label="Scene zoom">
          <button
            type="button"
            className="outline-btn"
            aria-label="Zoom out"
            disabled={zoom <= 0.5}
            onClick={() => zoomBy(0.8)}
          >
            <ZoomOut size={16} />
          </button>
          <button
            type="button"
            className="chart-now-btn"
            aria-label="Reset zoom"
            title="Reset zoom"
            onClick={camera.resetZoom}
          >
            {Math.round(100 * zoom)}%
          </button>
          <button
            type="button"
            className="outline-btn"
            aria-label="Zoom in"
            disabled={zoom >= 3}
            onClick={() => zoomBy(1.25)}
          >
            <ZoomIn size={16} />
          </button>
        </div>
        <p id="orbit-help">Drag or use arrows to rotate. Scroll, pinch, or use + / − to zoom.</p>
        <label className="check-field">
          <input type="checkbox" checked={shell} onChange={e => setShell(e.target.checked)} /> Show
          tidal bulges
        </label>
      </div>
      <div className="orbit-details">
        {shell && (
          <div className="orbit-tide-controls">
            <div className="segmented" role="group" aria-label="Tidal bulge sources">
              {(
                [
                  ...(hasTides ? [['prediction', 'Station tide'] as const] : []),
                  ['gauge', 'Gauge level'],
                  ['combined', 'Moon + Sun'],
                  ['lunar', 'Moon only'],
                  ['solar', 'Sun only'],
                ] as const
              ).map(([id, label]) => (
                <button
                  type="button"
                  key={id}
                  aria-pressed={bulgeView === id}
                  className={bulgeView === id ? 'selected' : ''}
                  onClick={() => setBulgeView(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="orbit-tide-legend" aria-label="Idealized tide relative to mean">
              <b>
                {tideSource === 'solar' ? 'Sun' : tideSource === 'lunar' ? 'Moon' : 'Moon + Sun'}{' '}
                tidal forcing
              </b>
              <span>Below mean</span>
              <i aria-hidden="true" />
              <span>Above mean</span>
            </div>
            <label className="orbit-speed ocean-lag">
              Ocean response lag
              <select value={oceanLag} onChange={e => setOceanLag(Number(e.target.value))}>
                {[0, 1, 2, 3, 6].map(hours => (
                  <option key={hours} value={hours}>
                    {hours === 0 ? 'In phase' : hours === 1 ? '1 hour' : hours + ' hours'}
                  </option>
                ))}
              </select>
            </label>
            <p className="ocean-response-key">
              The raised blue ocean uses the forcing from {railLabel.format(t - oceanLag * HOUR)}.
            </p>
            {!tideSource && (
              <p>
                {predictedView
                  ? 'Mint shows the selected tide. Gold marks the highest predicted high tide that day.'
                  : 'Mint shows the measured or forecast gauge level at the selected time.'}{' '}
                The gauge uses the same feet scale across dates, with wider spacing near datum zero.
              </p>
            )}
          </div>
        )}
        <section className="scene-forecast" aria-labelledby="scene-forecast-heading">
          <h2 id="scene-forecast-heading">Tide forecast</h2>
          <p>
            {historical
              ? 'Predicted tides for the 24 hours after the selected time.'
              : peak
                ? `${localSite ? 'Creek gauge forecast' : 'NOAA water-level forecast'} through ${stampScene(modeled[modeled.length - 1].t)}. Highest modeled level in this period: ${feet(peak.v)} ft ${site.datum} at ${stampScene(peak.t)}.`
                : localSite && local?.feeds.mouth.state === 'stale'
                  ? 'Gauge forecast paused while the creek entrance reading is delayed.'
                  : 'Water-level forecast unavailable for this period.'}
          </p>
          {tideOutlook.length ? (
            <>
              <p>
                Astronomical high and low tides · NOAA{' '}
                {localSite
                  ? site.tideStationId + ' · ft MLLW'
                  : site.stationId + ' · ft ' + site.datum}
              </p>
              <div className="scene-tides">
                {tideOutlook.map(row => (
                  <button
                    type="button"
                    key={row.t}
                    onClick={() => (row.t <= end ? seek(row.t) : chooseTime(row.t))}
                  >
                    <b>{row.type === 'H' ? 'High tide' : 'Low tide'}</b>
                    <strong>{feet(row.v)} ft</strong>
                    <time dateTime={new Date(row.t).toISOString()}>{railLabel.format(row.t)}</time>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <p>
              {!live && !block && !archiveError
                ? 'Loading predicted tide times…'
                : 'No astronomical high or low predictions available for this station and time.'}
            </p>
          )}
        </section>
        <div className="orbit-stats">
          <div>
            <small>Moon phase</small>
            <h3>{phase}</h3>
            <p>
              {Math.round(100 * sky.lit)}% illuminated · {Math.round(sky.moonKm).toLocaleString()}{' '}
              km from Earth
            </p>
          </div>
          <div>
            <small>Sun–Moon separation</small>
            <h3>{sky.angle.toFixed(1)}°</h3>
            <p>Angle from the center of Earth</p>
          </div>
          <div>
            <small>Tidal influence</small>
            <h3>{tendency}</h3>
            <p>
              {alignment > 0.87
                ? 'The two tidal pulls reinforce each other, favoring a wider tidal range.'
                : alignment < 0.32
                  ? 'The pulls act across one another, favoring a narrower tidal range.'
                  : 'The two pulls partly reinforce each other as the Moon moves through its orbit.'}
            </p>
          </div>
        </div>
        <p className="orbit-note">
          Earth follows the gold path around the Sun. The short trail traces the Moon’s last four
          days around Earth. The green pattern follows the{' '}
          {tideSource === 'solar' ? 'Sun' : tideSource === 'lunar' ? 'Moon' : 'Moon and Sun'}. At
          each ocean location the blue mesh follows the earlier forcing. Its height is exaggerated
          and the delay is illustrative. Actual tidal timing varies by basin and coastline. The
          station marker stays at its geographic coordinates. Body sizes and distances use different
          scales.{' '}
          <a
            href="https://oceanservice.noaa.gov/education/tutorial_tides/tides06_variations.html"
            target="_blank"
            rel="noreferrer"
          >
            NOAA tide science
          </a>
        </p>
      </div>
    </section>
  );
}
