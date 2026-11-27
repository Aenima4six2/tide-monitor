import { DailyLevelChange } from '../components/feedback/DailyLevelChange.tsx';
import { ArchiveChart, ChartRange } from '../components/charts/ArchiveChart.tsx';
import type { StationHistory, Dashboard as Snapshot } from '../../shared/snapshots.ts';
import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Clock3,
  CloudRain,
  Gauge,
  Waves,
  Wind,
} from 'lucide-react';
import { chartLogs } from '../components/charts/LogMarkers.tsx';
import { WaterChart } from '../components/charts/WaterChart.tsx';
import { AdvisoryDetails } from '../components/feedback/AdvisoryDetails.tsx';
import { SectionInfo } from '../components/feedback/SectionInfo.tsx';
import type { Trace } from '../components/charts/WaterChart.tsx';
import { age, clock, remaining, stamp as formatStamp } from '../formatting/time.ts';
import { feet, signed, wind } from '../formatting/measurements.ts';
import { HOUR } from '../../shared/time.ts';
import type { Advisory } from '../../shared/water.ts';
import type { Station, LocalSite } from '../../shared/stations.ts';
import { Freshness } from '../components/feedback/Freshness.tsx';

const teal = '#70e5c6';
const violet = '#b0adf8';
const blue = '#80bcff';
const amber = '#f2ba73';
const minute = 60_000;

export function LocalOverview({
  site,
  waterLogHref,
  refreshDashboard,
  data,
  loading,
  openSettings,
  archive,
}: {
  site: LocalSite;
  waterLogHref: string;
  refreshDashboard: () => void;
  archive: StationHistory | null;
  data: Snapshot | null;
  loading: boolean;
  openSettings: () => void;
}) {
  const stamp = (t: number) => formatStamp(t, site.timezone);
  const stations = site.gauges;
  const [station, setStation] = useState<Station>('mouth');
  const [range, setRange] = useState(48);
  const [hidden, setHidden] = useState<string[]>([]);
  const [openedAdvisory, setOpenedAdvisory] = useState<Advisory | null>(null);
  if (!data)
    return (
      <div className="panel waiting">
        <Waves size={30} />
        <h2>{loading ? 'Loading station data…' : 'Dashboard unavailable'}</h2>
        <p>The water log and settings remain available from the navigation.</p>
      </div>
    );
  const { now, levels, tides, feeds, weather, settings, window, property, recovery } = data;
  const mouth = levels.mouth.at(-1);
  const previous =
    mouth && levels.mouth.find(row => row.t >= mouth.t - HOUR && row.t <= mouth.t - 0.75 * HOUR);
  const movement = mouth && previous ? mouth.v - previous.v : null;
  const stage = feeds.mouth.state === 'current' && mouth ? mouth : null;
  const latest = levels[station].at(-1);
  const high = tides.find(row => row.type === 'H' && row.t > now);
  const low = tides.find(row => row.type === 'L' && row.t > now);
  const threshold = settings.threshold;
  const predicted = data.forecast.filter(point => point.t >= now);
  const forecastPeak = predicted.reduce<(typeof predicted)[number] | undefined>(
    (peak, point) => (!peak || point.v > peak.v ? point : peak),
    undefined,
  );
  const rangeEnd = now + (station === 'upstream' ? 0 : range === 24 ? 8 : 24) * HOUR;
  const rangeStart = rangeEnd - range * HOUR;
  const observed: Trace = {
    label: 'Observed',
    points: levels[station],
    color: teal,
    gap: stations[station].cadence * 3 * minute,
    measured: true,
  };
  const lines: Trace[] = [observed];
  if (station === 'mouth') {
    if (data.localTide.length)
      lines.push({
        label: 'Usual tide (estimated)',
        points: data.localTide,
        color: violet,
        dash: true,
        gap: 45 * minute,
      });
    if (data.forecast.length)
      lines.push({
        label: 'Gauge forecast',
        points: data.forecast,
        color: blue,
        dash: true,
        gap: 45 * minute,
      });
    if (threshold !== null)
      lines.push({
        label: 'Site reference threshold',
        points: [
          { t: rangeStart, v: threshold },
          { t: rangeEnd, v: threshold },
        ],
        color: amber,
        dash: true,
        reference: true,
      });
  }
  if (station === 'reference') {
    if (data.referenceTide.length)
      lines.push({
        label: 'NOAA astronomical tide',
        points: data.referenceTide,
        color: violet,
        dash: true,
        gap: 18 * minute,
        astronomical: true,
      });
    if (data.referenceModel.length)
      lines.push({
        label: 'NOAA model guidance',
        points: data.referenceModel,
        color: blue,
        dash: true,
        gap: 18 * minute,
      });
  }
  const active = lines.filter(line => !hidden.includes(line.label));
  if (active.some(line => line.label === 'Gauge forecast')) {
    active.push(
      {
        label: 'Lower band',
        points: data.forecast.map(row => ({ t: row.t, v: row.low })),
        color: 'transparent',
        band: 'lower',
      },
      {
        label: 'Upper band',
        points: data.forecast.map(row => ({ t: row.t, v: row.high })),
        color: 'transparent',
        band: 'upper',
      },
    );
  }
  const buckle = feeds.reference.state === 'current' ? levels.reference.at(-1) : undefined;
  const buckleTide =
    buckle &&
    feeds.referenceTide.state === 'current' &&
    data.referenceTide.find(row => Math.abs(row.t - buckle.t) <= 60_000);
  const difference = buckle && buckleTide ? buckle.v - buckleTide.v : null;
  const outlook =
    window && threshold !== null
      ? window.peak.v >= threshold
        ? 'Threshold crossing estimated'
        : 'Threshold crossing possible'
      : threshold !== null && stage && stage.v >= threshold
        ? 'Gauge is above your threshold'
        : threshold !== null && data.forecast.length
          ? 'Below threshold in the forecast window'
          : threshold !== null && !stage
            ? 'Waiting for a fresh gauge reading'
            : 'Build your site history';
  const firstAdvisory = data.alerts[0];

  return (
    <>
      {firstAdvisory && (
        <section className="advisory" aria-label="Weather advisory">
          <AlertTriangle size={22} />
          <div>
            <strong>{firstAdvisory.event}</strong>
            <p>
              {firstAdvisory.sender ?? 'NWS'} · Until {stamp(firstAdvisory.ends)}
              {feeds.alerts.state === 'stale' ? ' · Last retrieved earlier' : ''}
            </p>
          </div>
          <button type="button" onClick={() => setOpenedAdvisory(firstAdvisory)}>
            View advisory
          </button>
        </section>
      )}
      {openedAdvisory && (
        <AdvisoryDetails
          zone={site.timezone}
          alert={openedAdvisory}
          delayed={feeds.alerts.state === 'stale'}
          superseded={!data.alerts.some(alert => alert.version === openedAdvisory.version)}
          site={site}
          cleared={refreshDashboard}
          close={() => setOpenedAdvisory(null)}
        />
      )}

      <div className="metrics">
        <section className="metric featured">
          <div className="metric-label">
            <Waves size={17} /> Creek entrance{' '}
            <SectionInfo title="Creek entrance">
              The latest measured level at the creek mouth. The rising or falling label compares
              readings across the last hour.
            </SectionInfo>
            <Freshness feed={feeds.mouth} />
          </div>
          <div className="reading">
            {feet(mouth?.v)} <span>ft MHHW</span>
          </div>
          <div className="metric-foot">
            {stage && movement !== null ? (
              <>
                {movement > 0.04 ? (
                  <ArrowUpRight size={17} />
                ) : movement < -0.04 ? (
                  <ArrowDownRight size={17} />
                ) : (
                  <Activity size={16} />
                )}
                <b>{movement > 0.04 ? 'Rising' : movement < -0.04 ? 'Falling' : 'Steady'}</b>
                <span>· {age(stage.t, now)}</span>
              </>
            ) : mouth ? (
              `Last reading ${stamp(mouth.t)}`
            ) : (
              'Waiting for gauge observations'
            )}
          </div>
        </section>
        <section className="metric">
          <div className="metric-label">
            <Clock3 size={16} /> Next high tide{' '}
            <SectionInfo title="Next high tide">
              NOAA predicts when the astronomical tide peaks. Wind, rain, and pressure can shift the
              actual peak and water level.
            </SectionInfo>
          </div>
          <div className="reading">{high ? clock(high.t, site.timezone) : '—'}</div>
          <div className="metric-foot">
            {high ? (
              <>
                <b>{feet(high.v)} ft MLLW</b>
                <span>· in {remaining(high.t, now)}</span>
              </>
            ) : (
              'NOAA prediction unavailable'
            )}
          </div>
        </section>
        <section className="metric">
          <div className="metric-label">
            <Gauge size={17} /> Seasonal percentile{' '}
            <SectionInfo title="Seasonal percentile">
              The latest complete daily peak compared with archived peaks around the same time of
              year. A rank of 90 means it was higher than about 90% of those peaks.
            </SectionInfo>
          </div>
          <div className="reading">
            {data.percentile ? Math.round(data.percentile.rank) : '—'}
            {data.percentile && <span> / 100</span>}
          </div>
          <div className="metric-foot">
            {data.percentile ? (
              <>
                <b>{feet(data.percentile.peak)} ft</b>
                <span>· {stamp(data.percentile.t).split(',')[0]} peak</span>
              </>
            ) : (
              'Awaiting enough complete archived days'
            )}
          </div>
        </section>
        <section className="metric">
          <div className="metric-label">
            <Activity size={16} /> Reference tide anomaly{' '}
            <SectionInfo title="Reference tide anomaly">
              The measured level minus NOAA’s tide prediction at the reference station. Positive
              values show how far above the predicted tide the river is running.
            </SectionInfo>
          </div>
          <div className="reading">
            {difference === null ? '—' : signed(difference)} <span>ft</span>
          </div>
          <div className="metric-foot">Observed minus astronomical tide</div>
        </section>
      </div>

      <div className="overview-grid dashboard-grid">
        <section className="panel level-panel">
          <div className="panel-heading">
            <div>
              <div className="heading-with-info">
                <h2>Water levels</h2>
                <SectionInfo title="Water levels">
                  Move along the chart to compare all visible series at the same time. The mint line
                  marks now. Click a legend item to hide or show that series.
                </SectionInfo>
              </div>
              <p>
                {stations[station].detail} · feet above {stations[station].datum}
              </p>
            </div>
            <ChartRange value={range} change={setRange} />
          </div>
          <div className="station-tabs" aria-label="Water level station">
            {Object.entries(stations).map(([id, item]) => (
              <button
                type="button"
                key={id}
                className={id === station ? 'selected' : ''}
                aria-pressed={id === station}
                onClick={() => {
                  setStation(id as Station);
                  setHidden([]);
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
          {range > 72 ? (
            <ArchiveChart
              site={site}
              archive={archive}
              name={stations[station].label}
              datum={stations[station].datum}
              station={stations[station]}
              zone={site.timezone}
              hours={range}
              now={now}
            />
          ) : (
            <>
              <div className="chart-meta">
                <Freshness feed={feeds[station]} />
                {latest && <span>Last reading {stamp(latest.t)}</span>}
              </div>
              <WaterChart
                zone={site.timezone}
                key={station}
                label={`${stations[station].label} time series in feet above ${stations[station].datum}`}
                traces={active}
                logs={chartLogs(archive?.history.reports, stations[station])}
                start={rangeStart}
                end={rangeEnd}
                cursor={{
                  now,
                  datum: stations[station].datum,
                  tides: station === 'mouth' ? tides : undefined,
                }}
              />
              <div className="legend" aria-label="Chart series">
                {lines.map(line => (
                  <button
                    key={line.label}
                    aria-pressed={!hidden.includes(line.label)}
                    type="button"
                    onClick={() =>
                      setHidden(current =>
                        current.includes(line.label)
                          ? current.filter(name => name !== line.label)
                          : [...current, line.label],
                      )
                    }
                  >
                    <i
                      style={{
                        borderColor: line.color,
                        borderTopStyle: line.dash ? 'dashed' : 'solid',
                      }}
                    />
                    {line.label}
                  </button>
                ))}
              </div>
              <p className="caption">
                {station === 'mouth'
                  ? 'The usual tide curve fits repeating tidal cycles to past entrance-gauge readings. Shading shows the historical forecast-error band.'
                  : station === 'reference'
                    ? 'Observed, astronomical, and modeled levels share the reference station’s NAVD88 datum.'
                    : 'The USGS gage datum is specific to the upstream station.'}
              </p>
              <details className="inline-details">
                <summary>Latest readings and sources</summary>
                <p>
                  <a href={stations[station].url} target="_blank" rel="noreferrer">
                    {stations[station].detail}
                  </a>
                </p>
                {levels[station]
                  .slice(-6)
                  .reverse()
                  .map(row => (
                    <div className="data-row" key={row.t}>
                      <span>{stamp(row.t)}</span>
                      <b>
                        {feet(row.v)} ft {stations[station].datum}
                      </b>
                    </div>
                  ))}
              </details>
            </>
          )}
        </section>

        <section className="panel outlook">
          <div className="outlook-icon">
            <Waves size={22} />
          </div>
          <div className="heading-with-info">
            <h2>Site outlook</h2>
            <SectionInfo title="Site outlook">
              Set the gauge level where water usually reaches your site. The outlook compares
              forecasts against that level. Wet and dry Water Log entries help estimate what happens
              at the site.
            </SectionInfo>
          </div>
          <strong className="outlook-status">{outlook}</strong>
          <div className="outlook-forecast">
            <h3>Tide forecast</h3>
            <p>
              {forecastPeak && feeds.mouth.state === 'current'
                ? `Highest modeled level through ${stamp(predicted[predicted.length - 1].t)} is ${feet(forecastPeak.v)} ft MHHW at ${stamp(forecastPeak.t)}. Error band ${feet(forecastPeak.low)} to ${feet(forecastPeak.high)} ft.`
                : feeds.mouth.state !== 'current'
                  ? 'Gauge forecast paused while the creek entrance reading is delayed or unavailable.'
                  : 'No validated gauge forecast is available for the upcoming period.'}
            </p>
            {high && (
              <p>
                Next astronomical high · {stamp(high.t)} · {feet(high.v)} ft MLLW (NOAA{' '}
                {site.tideStationId})
              </p>
            )}
          </div>
          <p>
            {threshold === null
              ? 'Add a Water Log entry when the creek looks high. The gauges supply the water levels.'
              : `Your reference is ${feet(threshold)} ft MHHW at the creek entrance gauge.`}
          </p>
          {window && (
            <dl className="window">
              <div>
                <dt>Estimated crossing</dt>
                <dd>
                  {window.onset
                    ? stamp(window.onset)
                    : window.peak.v >= (threshold ?? Infinity)
                      ? 'At or near forecast start'
                      : 'Within error band only'}
                </dd>
              </div>
              <div>
                <dt>Estimated peak</dt>
                <dd>
                  {feet(window.peak.v)} ft · {stamp(window.peak.t)}
                </dd>
              </div>
              <div>
                <dt>Estimated fall below</dt>
                <dd>{window.end ? stamp(window.end) : 'Unresolved in this window'}</dd>
              </div>
              {window.onset && window.end && (
                <div>
                  <dt>Time above threshold</dt>
                  <dd>{remaining(window.end, window.onset)}</dd>
                </div>
              )}
              {(window.possibleStart || window.possibleEnd) && (
                <div>
                  <dt>Upper-band crossing</dt>
                  <dd>
                    {window.possibleStart
                      ? clock(window.possibleStart, site.timezone)
                      : 'From forecast start'}{' '}
                    to {window.possibleEnd ? stamp(window.possibleEnd) : 'beyond horizon'}
                  </dd>
                </div>
              )}
            </dl>
          )}
          {recovery && (
            <p>
              <strong>Estimated site dry time {stamp(recovery.t)}</strong>
              <br />
              Historical lag range {stamp(recovery.early)} to {stamp(recovery.late)}. Average
              held-out lag error {recovery.maeMinutes} min.
            </p>
          )}
          <p className="small">
            {property ? (
              <>
                Estimated flooding chance <b>{Math.round(property.probability * 100)}%</b> ·{' '}
                {property.samples} or more comparable reports and {property.tested} held-out tides.
              </>
            ) : (
              'A site flooding probability will appear after water log data passes a historical check.'
            )}
          </p>
          {threshold === null ? (
            <a className="outline-btn" href={waterLogHref}>
              Open Water Log
            </a>
          ) : (
            <button type="button" className="outline-btn" onClick={openSettings}>
              Edit gauge threshold
            </button>
          )}
          {data.skill.length > 0 && (
            <details className="inline-details">
              <summary>Gauge forecast validation</summary>
              <p>
                Mean absolute error in feet on a later, held-out period. The forecast appears
                through leads that beat both benchmarks.
              </p>
              <table>
                <thead>
                  <tr>
                    <th>Lead</th>
                    <th>Model</th>
                    <th>Flat</th>
                    <th>Tide</th>
                    <th>In band</th>
                  </tr>
                </thead>
                <tbody>
                  {data.skill.map(row => (
                    <tr key={row.lead}>
                      <td>{row.lead}h</td>
                      <td>{feet(row.mae)}</td>
                      <td>{feet(row.persistenceMae)}</td>
                      <td>{feet(row.tideMae)}</td>
                      <td>{Math.round(row.coverage * 100)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          )}
          <DailyLevelChange
            site={site}
            now={now}
            gauge={{
              ...stations.mouth,
              observed: feeds.mouth.state === 'current' ? levels.mouth : [],
            }}
            tideGauge={{
              ...stations.reference,
              label: stations.reference.detail,
              observed: feeds.reference.state === 'current' ? levels.reference : [],
              astronomical: feeds.referenceTide.state === 'current' ? data.referenceTide : [],
            }}
            alerts={feeds.alerts.state === 'current' ? data.alerts : []}
            onAdvisory={setOpenedAdvisory}
          />
        </section>
        <section className="panel weather-panel">
          <div className="panel-heading">
            <div>
              <div className="heading-with-info">
                <h2>Weather and river conditions</h2>
                <SectionInfo title="Weather and river conditions">
                  Use wind, pressure, rain, and creek flow to understand why measured levels may
                  differ from the tide prediction. Each value has its own source and timestamp.
                </SectionInfo>
              </div>
              <p>
                {site.sources?.weather
                  ? `Weather station ${site.sources.weather}`
                  : 'Weather station'}
                {site.sources?.usgs
                  ? ` · USGS ${site.sources.usgs} discharge`
                  : ' · USGS discharge'}
              </p>
            </div>
            <Wind size={21} />
          </div>
          <div className="weather-grid">
            <div>
              <span>Wind</span>
              <strong>
                {weather?.windMph == null
                  ? '—'
                  : `${wind(weather.direction)} ${Math.round(weather.windMph)} mph`}
              </strong>
              <small>
                {weather?.gustMph != null
                  ? `Gusts ${Math.round(weather.gustMph)} mph`
                  : 'Gust unavailable'}
              </small>
            </div>
            <div>
              <span>Station pressure</span>
              <strong>
                {weather?.pressure == null ? '—' : `${weather.pressure.toFixed(1)} hPa`}
              </strong>
              <small>
                {weather?.pressureChange == null
                  ? 'Change unavailable'
                  : `${signed(weather.pressureChange, 1)} hPa over ~6h`}
              </small>
            </div>
            <div>
              <span>Rainfall</span>
              <strong>{weather?.rain24 == null ? '—' : `${weather.rain24.toFixed(2)} in`}</strong>
              <small>
                Past 24h ·{' '}
                {weather?.rainAhead == null
                  ? 'forecast unavailable'
                  : `${weather.rainAhead.toFixed(2)} in next 48h`}
              </small>
            </div>
            <div>
              <span>Tidally filtered flow</span>
              <strong>{data.flow ? `${Math.round(data.flow.v)} cfs` : '—'}</strong>
              <small>
                <Freshness feed={feeds.flow} /> {data.flow && stamp(data.flow.t)}
              </small>
            </div>
          </div>
          <p className="caption">
            <Freshness feed={feeds.weather} /> {weather && stamp(weather.t)}
            {weather?.onshoreHours != null && weather.onshoreHours >= 2
              ? ` · ${weather.onshoreHours.toFixed(1)}h of E/NE winds at 10+ mph`
              : ''}
          </p>
          <p className="conditions">
            {data.residual && data.residual.point.v >= 0.5
              ? `The creek entrance is ${feet(data.residual.point.v)} ft above its usual tide for this time${data.residual.hours >= 1 ? ` and has stayed at least 0.50 ft above it for ${data.residual.hours.toFixed(1)} hours` : ''}. `
              : data.residual && data.residual.point.v <= -0.5
                ? `The entrance is ${feet(-data.residual.point.v)} ft below its usual tide for this time. `
                : ''}
            {weather?.onshoreHours != null &&
            weather.onshoreHours >= 2 &&
            feeds.weather.state === 'current'
              ? 'Sustained east or northeast winds have been observed. '
              : ''}
            {weather?.pressureChange != null &&
            weather.pressureChange <= -3 &&
            feeds.weather.state === 'current'
              ? 'Falling pressure can contribute to higher coastal water levels. '
              : ''}
            {weather?.rain24 != null && weather.rain24 >= 1 && feeds.weather.state === 'current'
              ? 'Recent rain could be contributing to creek discharge. '
              : ''}
            {data.alerts.length
              ? 'NWS has issued flood or storm guidance for this area.'
              : 'Wind, pressure, and discharge give context for departures from the tide cycle.'}
          </p>
          {data.alerts.slice(1).map(alert => (
            <p key={alert.id}>
              <button
                type="button"
                className="inline-action"
                onClick={() => setOpenedAdvisory(alert)}
              >
                {alert.event} · {stamp(alert.ends)}
              </button>
            </p>
          ))}
          <p className="caption">
            <CloudRain size={14} /> Past rain uses Iowa Environmental Mesonet station reports.
            Forecast rain uses the NWS grid at the primary gauge.
          </p>
        </section>
        <section className="panel tide-panel">
          <div className="panel-heading">
            <div>
              <div className="heading-with-info">
                <h2>Astronomical tides</h2>
                <SectionInfo title="Astronomical tides">
                  NOAA’s predicted highs and lows help you time a visit or Water Log entry. The
                  heights use the local MLLW datum.
                </SectionInfo>
              </div>
              <p>NOAA {site.tideStationId} · ft MLLW</p>
            </div>
            <Freshness feed={feeds.tides} />
          </div>
          {low && <p className="caption">Next low in {remaining(low.t, now)}</p>}
          {tides
            .filter(row => row.t > now)
            .slice(0, 6)
            .map(row => (
              <div className="tide-row" key={row.t}>
                {row.type === 'H' ? <ArrowUpRight size={18} /> : <ArrowDownRight size={18} />}
                <div>
                  <b>
                    {row.extreme ? 'Unusually high' : row.type === 'H' ? 'High tide' : 'Low tide'}
                  </b>
                  <span>{stamp(row.t)}</span>
                </div>
                <strong>{feet(row.v)} ft</strong>
              </div>
            ))}
          {!high && !low && <p className="caption">Predictions are unavailable.</p>}
          <p className="caption">
            Unusually high tides meet or exceed the 99th percentile of 2025 NOAA predicted highs for
            this station.
          </p>
        </section>
      </div>
    </>
  );
}
