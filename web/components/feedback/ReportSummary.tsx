import { SectionInfo } from '../feedback/SectionInfo.tsx';
import { formTime, remaining } from '../../formatting/time.ts';
import { ZONE } from '../../../shared/time.ts';
import type { Report } from '../../../shared/reports.ts';

export function ReportSummary({ reports, zone = ZONE }: { reports: Report[]; zone?: string }) {
  const classified = reports.filter(row => row.degree !== 'unspecified');
  const wet = classified.filter(row => row.degree !== 'dry');
  const dry = classified.length - wet.length;
  const timed = wet.filter(row => row.onset && row.dry);
  const longest = Math.max(0, ...timed.map(row => (row.dry ?? 0) - (row.onset ?? 0)));
  const byMonth = new Map<string, { wet: number; dry: number }>();
  for (const row of classified) {
    const month = formTime(row.t, zone).slice(0, 7);
    const counts = byMonth.get(month) ?? { wet: 0, dry: 0 };
    if (row.degree === 'dry') counts.dry++;
    else counts.wet++;
    byMonth.set(month, counts);
  }
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <div className="heading-with-info">
            <h2>Recorded flooding</h2>
            <SectionInfo title="Recorded flooding">
              Compare wet and dry reports by month. The counts depend on how often you log
              conditions, so include dry observations as well as floods.
            </SectionInfo>
          </div>
          <p>Based on entries in your water log</p>
        </div>
      </div>
      <div className="weather-grid">
        <div>
          <span>Wet reports</span>
          <strong>{wet.length}</strong>
        </div>
        <div>
          <span>Dry reports</span>
          <strong>{dry}</strong>
        </div>
        <div>
          <span>Longest timed report</span>
          <strong>{longest ? remaining(longest, 0) : '—'}</strong>
        </div>
        <div>
          <span>Maximum reported depth</span>
          <strong>
            {wet.some(row => row.depth !== null)
              ? `${Math.max(...wet.map(row => row.depth ?? 0))} in`
              : '—'}
          </strong>
        </div>
      </div>
      {[...byMonth].slice(0, 12).map(([month, counts]) => (
        <div className="data-row" key={month}>
          <b>{month}</b>
          <span>
            {counts.wet} wet · {counts.dry} dry
          </span>
        </div>
      ))}
      <p className="caption">
        Reporting effort can vary by month, so counts describe recorded observations.
      </p>
    </section>
  );
}
