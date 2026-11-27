import { useState } from 'react';
import { RecentWeatherStatements } from './RecentWeatherStatements.tsx';
import type { Site } from '../../../shared/stations.ts';
import type { Advisory, Point } from '../../../shared/water.ts';
import { dailyLevelChange, comparePrediction } from '../../calculations/dailyLevelChange.ts';
import { feet } from '../../formatting/measurements.ts';
import { stamp } from '../../formatting/time.ts';

type Gauge = { label: string; datum: string; url: string; observed: Point[] };
type TideGauge = Gauge & { astronomical: Point[] };

function direction(delta: number) {
  if (Math.abs(delta) < 0.005) return 'held steady';
  return (delta > 0 ? 'rose ' : 'fell ') + feet(Math.abs(delta)) + ' ft';
}

function relativeToTide(delta: number) {
  if (Math.abs(delta) < 0.005) return 'at prediction';
  return feet(Math.abs(delta)) + (delta > 0 ? ' ft above prediction' : ' ft below prediction');
}

type ComparisonProps = {
  site: Site;
  now: number;
  gauge: Gauge;
  tideGauge?: TideGauge;
  alerts: Advisory[];
  onAdvisory: (a: Advisory) => void;
};

export function DailyLevelChange(props: ComparisonProps) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="inline-details daily-change"
      onToggle={event => setOpen(event.currentTarget.open)}
    >
      <summary>Water level change since yesterday</summary>
      {open && <Comparison {...props} />}
    </details>
  );
}

function Comparison({ site, now, gauge, tideGauge, alerts, onAdvisory }: ComparisonProps) {
  const zone = site.timezone;
  const primary = dailyLevelChange(gauge.observed, now, zone, site.product === 'usgs' ? 8 : 3);
  const reference = tideGauge && site.product === 'local';
  const tidePair = reference ? dailyLevelChange(tideGauge.observed, now, zone, 3) : primary;
  const tide = tidePair && tideGauge && comparePrediction(tidePair, tideGauge.astronomical);
  return (
    <>
      {primary ? (
        <>
          <p>
            <a href={gauge.url} target="_blank" rel="noreferrer">
              {gauge.label}
            </a>{' '}
            <strong>{direction(primary.change)}</strong> since this time yesterday.
          </p>
          <dl className="window">
            {[primary.yesterday, primary.today].map(p => (
              <div key={p.t}>
                <dt>{stamp(p.t, zone)}</dt>
                <dd>
                  {feet(p.v)} ft {gauge.datum}
                </dd>
              </div>
            ))}
          </dl>
        </>
      ) : (
        <p>
          A fresh reading today and a reading near the same local time yesterday are needed for this
          comparison.
        </p>
      )}
      {tide && tidePair && tideGauge ? (
        <>
          {reference && (
            <p>
              At the reference gauge (
              <a href={tideGauge.url} target="_blank" rel="noreferrer">
                {tideGauge.label} · {tideGauge.datum}
              </a>
              ), the measured level <strong>{direction(tidePair.change)}</strong> from{' '}
              {stamp(tidePair.yesterday.t, zone)} to {stamp(tidePair.today.t, zone)}.
            </p>
          )}
          <p>
            NOAA’s predicted tide <b>{direction(tide.predicted)}</b> at this gauge. The measured
            level was {relativeToTide(tide.residualYesterday)} yesterday and{' '}
            {relativeToTide(tide.residualToday)} today. Measured minus predicted{' '}
            <b>{direction(tide.remainder)}</b>.
          </p>
          <p>
            Wind, air pressure and runoff can affect that difference. Tide predictions also have
            some error.
          </p>
        </>
      ) : (
        (primary || reference) && (
          <p>
            {reference
              ? 'The NOAA reference gauge needs matching measurements and tide predictions for both days to show how the tide changed there.'
              : 'A tidal breakdown requires predictions at this gauge for both readings.'}
          </p>
        )
      )}
      {alerts.map(alert => (
        <button
          type="button"
          className="inline-action"
          key={alert.id}
          onClick={() => onAdvisory(alert)}
        >
          Local advisory · {alert.event}
        </button>
      ))}
      <RecentWeatherStatements site={site} now={now} />
    </>
  );
}
