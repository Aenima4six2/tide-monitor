import type { StationOption } from './stations.ts';

const normalized = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
export function rankStations(rows: StationOption[], query: string, requireTextMatch = true) {
  const q = normalized(query);
  const terms = q.split(' ').filter(Boolean);
  const ranked = [];
  for (const row of rows) {
    const name = normalized(row.name);
    const id = normalized(row.id);
    const searchable = [
      name,
      id,
      normalized(row.region),
      normalized(row.code ?? ''),
      normalized(row.agency),
      normalized(row.stationId ?? ''),
    ].join(' ');
    if (requireTextMatch && !terms.every(term => searchable.includes(term))) continue;
    const rank =
      id === q || row.stationId?.toLowerCase() === q
        ? 0
        : name === q
          ? 1
          : name.startsWith(q)
            ? 2
            : name.includes(q)
              ? 3
              : 4;
    ranked.push({ row, rank });
  }
  return ranked
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        a.row.name.localeCompare(b.row.name) ||
        a.row.agency.localeCompare(b.row.agency) ||
        a.row.id.localeCompare(b.row.id),
    )
    .slice(0, 70)
    .map(r => r.row);
}
