import { DAY, localDate } from '../../../shared/time.ts';
import { historyCutoff } from '../../../shared/retention.ts';
import type { RecentDay } from '../../../shared/snapshots.ts';
import type { Site, LocalGauge } from '../../../shared/stations.ts';
import type { Report } from '../../../shared/reports.ts';
import { WaterChart } from './WaterChart.tsx';
import { chartLogs } from './LogMarkers.tsx';

export function RecentHistoryChart({
  months,
  days,
  station,
  reports,
  zone,
  now = Date.now(),
}: {
  months: number;
  days?: RecentDay[];
  station: Site | LocalGauge;
  reports?: Report[];
  zone?: string;
  now?: number;
}) {
  const firstDay = localDate(historyCutoff(months, now), zone);
  const lastDay = localDate(now, zone);
  const start = Date.parse(firstDay);
  const end = Date.parse(lastDay);
  const points = (days ?? []).filter(row => row.t >= start && row.t <= end);
  // The summary axis stores station-local dates as UTC midnight values.
  const logs = chartLogs(reports, station)
    .filter(row => row.report.t <= now)
    .map(log => ({ ...log, plotTime: Date.parse(localDate(log.report.t, zone)) }))
    .filter(log => log.plotTime >= start && log.plotTime <= end);
  if (!points.length && !logs.length)
    return <p className="empty">No saved readings or log entries in this period.</p>;
  return (
    <WaterChart
      label={
        ('role' in station ? station.label : station.name) +
        ' daily water levels in feet ' +
        station.datum
      }
      long
      summaryPeriod="day"
      zone={zone}
      start={start}
      end={end}
      logs={logs}
      traces={[
        { label: 'Daily mean', points, color: '#70e5c6', dots: true, gap: DAY },
        {
          label: 'Daily high',
          points: points.flatMap(row => (row.high === null ? [] : [{ t: row.t, v: row.high }])),
          color: '#b0adf8',
          dots: true,
          dash: true,
          gap: DAY,
        },
      ]}
    />
  );
}
