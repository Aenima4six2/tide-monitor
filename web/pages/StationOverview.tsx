import { DailyLevelChange } from '../components/feedback/DailyLevelChange.tsx';
import { ArchiveChart, ChartRange } from '../components/charts/ArchiveChart.tsx';
import type { StationHistory, StationDashboard } from '../../shared/snapshots.ts';
import { useState } from 'react';
import { Activity, AlertTriangle, ArrowDownRight, ArrowUpRight, Clock3, Waves } from 'lucide-react';
import { chartLogs } from '../components/charts/LogMarkers.tsx';
import { WaterChart } from '../components/charts/WaterChart.tsx';
import { AdvisoryDetails } from '../components/feedback/AdvisoryDetails.tsx';
import { SectionInfo } from '../components/feedback/SectionInfo.tsx';
import type { Trace } from '../components/charts/WaterChart.tsx';
import { Freshness } from '../components/feedback/Freshness.tsx';
import { age, remaining, stamp } from '../formatting/time.ts';
import { feet, signed } from '../formatting/measurements.ts';
import { HOUR } from '../../shared/time.ts';
import type { Advisory } from '../../shared/water.ts';
import type { Site } from '../../shared/stations.ts';

export function StationOverview({
  waterLogHref,
  refreshDashboard,
  site,
  data,
  settings,
  archive,
}: {
  waterLogHref: string;
  refreshDashboard: () => void;
  archive: StationHistory | null;
  site: Site;
  data: StationDashboard | null;
  settings: () => void;
}) {
  const [range, setRange] = useState(48);
  const [hidden, setHidden] = useState<string[]>([]);
  const [openedAdvisory, setOpenedAdvisory] = useState<Advisory | null>(null);
  const time = (t: number) => stamp(t, site.timezone);
  if (!data)
    return (
      <div className="panel waiting">
        <Waves size={28} />
        <h2>Loading {site.name}…</h2>
      </div>
    );
  const { now, feeds, tides } = data;
  const last = data.observed.at(-1);
  const old =
    last && data.observed.find(row => row.t >= last.t - HOUR && row.t <= last.t - 0.75 * HOUR);
  const upcoming = tides.filter(tide => tide.t > now);
  const high = upcoming.find(t => t.type === 'H');
  const low = upcoming.find(t => t.type === 'L');
  const prediction =
    last &&
    feeds.astronomical?.state === 'current' &&
    data.astronomical.find(row => Math.abs(row.t - last.t) <= 60_000);
  const comparisonGauge = {
    label: site.name,
    datum: site.datum,
    url: site.url,
    observed: feeds.observed.state === 'current' ? data.observed : [],
  };
  const threshold = data.settings.threshold;
  const end =
    now +
    (data.modeled.length || data.astronomical.length || site.predictionOnly
      ? Math.min(24, range / 3) * HOUR
      : 0);
  const start = end - range * HOUR;
  const traces: Trace[] = site.predictionOnly
    ? []
    : [
        {
          color: '#70e5c6',
          label: 'Observed',
          points: data.observed,
          gap: (site.product === 'usgs' ? 60 : 18) * 60_000,
          measured: true,
        },
      ];
  if (site.predictionOnly && !data.astronomical.length && tides.length)
    traces.push({
      label: 'Predicted highs and lows',
      points: tides,
      color: '#b0adf8',
      dots: true,
      gap: 0,
    });
  if (data.astronomical.length)
    traces.push({
      color: '#b0adf8',
      label: 'NOAA astronomical tide',
      points: data.astronomical,
      dash: true,
      gap: 18 * 60_000,
      astronomical: true,
    });
  if (data.modeled.length)
    traces.push({
      color: '#80bcff',
      label: 'NOAA model guidance',
      points: data.modeled,
      dash: true,
      gap: 18 * 60_000,
    });
  if (threshold !== null)
    traces.push({
      color: '#f2ba73',
      label: 'Site reference threshold',
      points: [
        { t: start, v: threshold },
        { t: end, v: threshold },
      ],
      dash: true,
      reference: true,
    });
  const modelHigh =
    feeds.modeled.state === 'current'
      ? data.modeled
          .filter(row => row.t > now)
          .reduce<(typeof data.modeled)[number] | null>(
            (highest, row) => (!highest || row.v > highest.v ? row : highest),
            null,
          )
      : null;
  const movement = !old || !last || feeds.observed.state !== 'current' ? null : last.v - old.v;
  return (
    <>
      {data.alerts.map(alert => (
        <section className="advisory" key={alert.id}>
          <AlertTriangle size={20} />
          <div>
            <b>{alert.event}</b>
            <p>
              {alert.sender ?? 'National Weather Service'} · Until {time(alert.ends)}
              {feeds.alerts.state === 'stale' ? ' · Last retrieved earlier' : ''}
            </p>
          </div>
          <button type="button" onClick={() => setOpenedAdvisory(alert)}>
            View advisory
          </button>
        </section>
      ))}
      {openedAdvisory && (
        <AdvisoryDetails
          alert={openedAdvisory}
          delayed={feeds.alerts.state === 'stale'}
          superseded={!data.alerts.some(alert => alert.version === openedAdvisory.version)}
          site={site}
          cleared={refreshDashboard}
          zone={site.timezone}
          close={() => setOpenedAdvisory(null)}
        />
      )}
      <div className="metrics">
        <section className="metric featured">
          <div className="metric-label">
            <Waves size={17} /> Observed level{' '}
            <SectionInfo title="Observed level">
              The latest water level recorded by this gauge in its stated datum. Use the timestamp
              to check how recent it is.
            </SectionInfo>
            <Freshness feed={feeds.observed} />
          </div>
          <div className="reading">
            {feet(last?.v)} <span>ft</span>
          </div>
          <div className="metric-foot">
            {movement === null ? (
              last ? (
                time(last.t)
              ) : site.predictionOnly ? (
                'Tide predictions only'
              ) : (
                'No recent observations'
              )
            ) : (
              <>
                <b>{movement > 0.04 ? 'Rising' : movement < -0.04 ? 'Falling' : 'Steady'}</b> ·{' '}
                {age(last!.t, now)}
              </>
            )}
          </div>
        </section>
        <section className="metric">
          <div className="metric-label">
            <Clock3 size={16} /> Next high tide{' '}
            <SectionInfo title="Next high tide">
              The next NOAA astronomical high for this station when predictions are available.
              Actual water levels respond to weather and flow.
            </SectionInfo>
          </div>
          <div className="reading">
            {feet(high?.v)} <span>ft</span>
          </div>
          <div className="metric-foot">
            {high ? `${time(high.t)} · in ${remaining(high.t, now)}` : 'Prediction unavailable'}
          </div>
        </section>
        <section className="metric">
          <div className="metric-label">
            <Clock3 size={16} /> Next low tide{' '}
            <SectionInfo title="Next low tide">
              The next predicted astronomical low for this station. Use it as a timing reference for
              your site observations.
            </SectionInfo>
          </div>
          <div className="reading">
            {feet(low?.v)} <span>ft</span>
          </div>
          <div className="metric-foot">
            {low ? `${time(low.t)} · in ${remaining(low.t, now)}` : 'Prediction unavailable'}
          </div>
        </section>
        <section className="metric">
          <div className="metric-label">
            <Activity size={16} /> Tide anomaly{' '}
            <SectionInfo title="Tide anomaly">
              Observed water level minus the same station’s predicted astronomical tide. A positive
              anomaly means water is running higher than predicted.
            </SectionInfo>
          </div>
          <div className="reading">
            {last && prediction && feeds.observed.state === 'current'
              ? signed(last.v - prediction.v)
              : '—'}{' '}
            <span>ft</span>
          </div>
          <div className="metric-foot">Observed minus same-station tide</div>
        </section>
      </div>
      <div className="overview-grid dashboard-grid gauge-grid">
        <section className="panel level-panel">
          <div className="panel-heading">
            <div>
              <div className="heading-with-info">
                <h2>Water levels</h2>
                <SectionInfo title="Water levels">
                  Move along the chart to compare all visible series at the same time. The mint line
                  marks now. Use the legend to hide or show a series.
                </SectionInfo>
              </div>
              <p>
                {site.agency} · {site.stationId} · ft {site.datum}
              </p>
            </div>
            <ChartRange value={range} change={setRange} />
          </div>
          {range > 72 ? (
            <ArchiveChart
              site={site}
              station={site}
              archive={archive}
              name={site.name}
              datum={site.datum}
              hours={range}
              now={now}
            />
          ) : (
            <>
              <div className="chart-meta">
                <Freshness feed={feeds.observed} />
                {last && <span>Last reading {time(last.t)}</span>}
              </div>
              <WaterChart
                label={`${site.name} water levels in feet ${site.datum}`}
                traces={traces.filter(row => !hidden.includes(row.label))}
                logs={chartLogs(archive?.history.reports, site)}
                start={start}
                end={end}
                zone={site.timezone}
                cursor={{ now, datum: site.datum, tides }}
              />
              <div className="legend">
                {traces.map(row => (
                  <button
                    type="button"
                    key={row.label}
                    aria-pressed={!hidden.includes(row.label)}
                    onClick={() =>
                      setHidden(current =>
                        current.includes(row.label)
                          ? current.filter(label => label !== row.label)
                          : [...current, row.label],
                      )
                    }
                  >
                    <i
                      style={{
                        borderColor: row.color,
                        borderTopStyle: row.dash ? 'dashed' : 'solid',
                      }}
                    />
                    {row.label}
                  </button>
                ))}
              </div>
              <details className="inline-details">
                <summary>Latest readings and source</summary>
                <p>
                  <a target="_blank" rel="noreferrer" href={site.url}>
                    {site.agency} · {site.stationId}
                  </a>
                </p>
                {data.observed
                  .slice(-6)
                  .reverse()
                  .map(row => (
                    <div className="data-row" key={row.t}>
                      <span>{time(row.t)}</span>
                      <b>
                        {feet(row.v)} ft {site.datum}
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
              Your threshold is the gauge reading you associate with flooding at your location. Use
              it to compare observations and any available NOAA model guidance.
            </SectionInfo>
          </div>
          <strong className="outlook-status">
            {threshold === null
              ? 'Build your site history'
              : feeds.observed.state !== 'current' || !last
                ? 'Current level unavailable'
                : last.v >= threshold
                  ? 'Gauge above your threshold'
                  : last.v >= threshold - data.settings.margin
                    ? 'Gauge nearing your threshold'
                    : 'Gauge below your threshold'}
          </strong>
          <p>
            {threshold === null
              ? 'Add a Water Log entry to keep the readings and what you saw at your site.'
              : `Your reference is ${feet(threshold)} ft ${site.datum}.`}
          </p>
          <p className="small">
            {modelHigh
              ? `NOAA model guidance peaks at ${feet(modelHigh.v)} ft ${site.datum} around ${time(modelHigh.t)}.`
              : 'No current hydrodynamic guidance is available from this station.'}
          </p>
          {threshold === null ? (
            <a className="outline-btn" href={waterLogHref}>
              Open Water Log
            </a>
          ) : (
            <button className="outline-btn" type="button" onClick={settings}>
              Edit gauge threshold
            </button>
          )}
          {!site.predictionOnly && (
            <DailyLevelChange
              site={site}
              now={now}
              gauge={comparisonGauge}
              tideGauge={
                site.product === 'noaa' && site.prediction === 'H'
                  ? {
                      ...comparisonGauge,
                      astronomical: feeds.astronomical.state === 'current' ? data.astronomical : [],
                    }
                  : undefined
              }
              alerts={feeds.alerts.state === 'current' ? data.alerts : []}
              onAdvisory={setOpenedAdvisory}
            />
          )}
        </section>
        {upcoming.length > 0 && (
          <section className="panel tide-panel">
            <div className="panel-heading">
              <div>
                <div className="heading-with-info">
                  <h2>Astronomical tides</h2>
                  <SectionInfo title="Astronomical tides">
                    These high and low times are calculated from the astronomical tide. Use the list
                    to schedule wet and dry observations.
                  </SectionInfo>
                </div>
                <p>NOAA CO-OPS · ft {site.datum}</p>
              </div>
              <Freshness feed={feeds.tides} />
            </div>
            {upcoming.slice(0, 6).map(tide => (
              <div className="tide-row" key={tide.t}>
                {tide.type === 'H' ? <ArrowUpRight size={17} /> : <ArrowDownRight size={17} />}
                <div>
                  <b>{tide.type === 'H' ? 'High tide' : 'Low tide'}</b>
                  <span>{time(tide.t)}</span>
                </div>
                <strong>{feet(tide.v)} ft</strong>
              </div>
            ))}
          </section>
        )}
      </div>
    </>
  );
}
