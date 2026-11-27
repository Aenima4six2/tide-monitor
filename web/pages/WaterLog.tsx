import { Camera, NotebookPen } from 'lucide-react';
import { SectionInfo } from '../components/feedback/SectionInfo.tsx';
import { feet } from '../formatting/measurements.ts';
import { stamp, remaining } from '../formatting/time.ts';
import { degrees } from '../../shared/reports.ts';
import type { History as Archive } from '../../shared/snapshots.ts';
import type { Report } from '../../shared/reports.ts';
import type { Site } from '../../shared/stations.ts';
import { ExportLink } from '../components/layout/ExportLink.tsx';

export function WaterLog({
  data,
  edit,
  site,
}: {
  data: Archive | null;
  edit: (report: Report | null) => void;
  site: Site | null;
}) {
  const format = (t: number) => stamp(t, site?.timezone);
  return (
    <section className="panel water-log-panel">
      <div className="panel-heading">
        <div className="heading-with-info">
          <h2>{site?.name ?? 'Water log'}</h2>
          <SectionInfo title="Water log">
            Each entry saves the available gauge readings. You can add notes, a photo, or what you
            saw at your site.
          </SectionInfo>
        </div>
      </div>
      {!data?.reports.length ? (
        <div className="empty">
          <NotebookPen size={28} />
          <h3>{data ? 'No entries yet' : 'Loading the water log…'}</h3>
          <p>Add an entry to save the current station readings.</p>
        </div>
      ) : (
        <div className="reports">
          {data.reports.map(row => (
            <article className="report" key={row.id}>
              {row.photo && (
                <a
                  href={`/api/reports/${row.id}/photo`}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Open observation photograph"
                >
                  <img
                    src={`/api/reports/${row.id}/photo`}
                    alt="Water log observation"
                    loading="lazy"
                  />
                </a>
              )}
              <div>
                <div className="report-status">
                  <strong>
                    {row.degree === 'unspecified' ? 'Water Log entry' : degrees[row.degree]}
                  </strong>{' '}
                  {row.photo && <Camera size={15} />}
                </div>
                <p>
                  {format(row.t)}
                  {row.depth != null && ` · ${row.depth} in deep`}
                </p>
                {row.notes && <p>{row.notes}</p>}
                {row.conditions ? (
                  <div className="log-readings">
                    {row.conditions.readings.map(r => (
                      <div key={r.source}>
                        <p>
                          <strong>{r.station}</strong> ·{' '}
                          {r.observed
                            ? `Observed ${feet(r.observed.v)} ft ${r.datum} · ${format(r.observed.t)}`
                            : 'No observed reading in the preceding hour'}
                        </p>
                        <p className="caption">
                          {r.source}
                          {r.predicted &&
                            ` · Astronomical tide ${feet(r.predicted.v)} ft ${r.datum} · ${format(r.predicted.t)}`}
                        </p>
                      </div>
                    ))}
                    {row.conditions.weather && (
                      <p className="caption">
                        Weather · {format(row.conditions.weather.t)} ·{' '}
                        {[
                          row.conditions.weather.windMph != null &&
                            `wind ${Math.round(row.conditions.weather.windMph)} mph`,
                          row.conditions.weather.pressure != null &&
                            `${row.conditions.weather.pressure.toFixed(1)} hPa`,
                          row.conditions.weather.rain24 != null &&
                            `${row.conditions.weather.rain24.toFixed(2)} in rain over 24h`,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}
                    {row.conditions.flow && (
                      <p className="caption">
                        USGS creek flow · {Math.round(row.conditions.flow.v)} cfs ·{' '}
                        {format(row.conditions.flow.t)}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="caption">
                    {row.gauge
                      ? `Matched gauge reading ${feet(row.gauge.v)} ft ${site?.datum ?? ''} · ${format(row.gauge.t)}`
                      : 'No gauge reading near this entry.'}
                  </p>
                )}
                {(row.onset || row.peak || row.dry) && (
                  <p className="caption">
                    {[
                      row.onset && `Onset ${format(row.onset)}`,
                      row.peak && `Peak ${format(row.peak)}`,
                      row.dry && `Dry ${format(row.dry)}`,
                      row.onset && row.dry && `Duration ${remaining(row.dry, row.onset)}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
              </div>
              <button className="outline-btn" onClick={() => edit(row)}>
                Edit
              </button>
            </article>
          ))}
        </div>
      )}
      <div className="export-list">
        {site && (
          <ExportLink file="reports" site={site}>
            Export Water Log
          </ExportLink>
        )}
      </div>
    </section>
  );
}
