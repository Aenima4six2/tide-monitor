import { rankStations } from '../../../shared/stationSearch.ts';
import type { LocalSite, StationSearchResult, Site } from '../../../shared/stations.ts';
import { useEffect, useRef, useState } from 'react';
import { MapPin, Search } from 'lucide-react';
import { searchStations, selectStation } from '../../api/stations.ts';

export function StationPicker({
  site,
  saved,
  groups,
}: {
  site?: Site;
  saved: (value: Site) => void;
  groups: LocalSite[];
}) {
  const [query, setQuery] = useState('');
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');
  const [attempt, retry] = useState(0);
  const [search, setSearch] = useState<{
    query: string;
    pages: StationSearchResult[];
    remaining: number;
  }>({
    query: '',
    pages: [],
    remaining: 1,
  });
  const inputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const q = query.trim().toLowerCase();
  useEffect(() => {
    const controller = new AbortController();
    const sources = ['noaa'];
    if (q.length >= 2) sources.push('nws');
    if (q.length >= 3 && (!/^\d+$/.test(q) || q.length >= 8)) sources.push('usgs');
    setSearch({ query: q, pages: [], remaining: sources.length });
    const timer = setTimeout(
      () => {
        for (const source of sources) {
          void searchStations(q, source, controller.signal)
            .catch(() => ({ rows: [], unavailable: [source.toUpperCase()] }))
            .then(page => {
              if (!controller.signal.aborted)
                setSearch(previous => ({
                  query: q,
                  pages: [...previous.pages, page],
                  remaining: previous.remaining - 1,
                }));
            });
        }
      },
      q ? 220 : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q, attempt]);
  const current = search.query === q;
  const options = current ? search.pages.flatMap(page => page.rows) : [];
  const visible = options.filter(
    option => !(option.agency === 'NWS' && groups.some(group => group.id === option.id)),
  );
  const results = q ? rankStations(visible, q, false) : visible;
  const selectedId =
    site?.product === 'local' && groups.some(group => group.id === site.id) ? null : site?.id;
  const unavailable = current ? search.pages.flatMap(page => page.unavailable) : [];
  const listing = !current || search.remaining > 0;
  const usgsId = q.replace(/^usgs[-\s]*/, '');
  async function select(id: string) {
    setPending(id);
    setError('');
    try {
      saved(await selectStation(id));
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not select this station.');
    } finally {
      setPending('');
    }
  }
  return (
    <div className="form">
      <label className="field">
        <span>
          <Search size={17} /> Station name, state, or ID
        </span>
        <input
          type="search"
          maxLength={100}
          ref={inputRef}
          onKeyDown={event => {
            if (event.key === 'ArrowDown') {
              const first = resultsRef.current?.querySelector<HTMLButtonElement>('button:enabled');
              if (first) {
                event.preventDefault();
                first.focus();
              }
            }
          }}
          value={query}
          onChange={event => {
            setError('');
            setQuery(event.target.value);
          }}
          placeholder="Search by station name, state, or ID"
        />
      </label>
      <p>
        Search by waterway, city, state, or station ID. Choose a NOAA tide station, an NWS river
        gauge, or a USGS gauge.
      </p>
      {/^[0-9]{8,15}$/.test(usgsId) && (
        <button
          className="outline-btn"
          type="button"
          disabled={Boolean(pending)}
          onClick={() => void select('usgs-' + usgsId)}
        >
          Use USGS {usgsId}
        </button>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {unavailable.length > 0 && (
        <p role="alert">
          {unavailable.join(', ')} search is temporarily unavailable.{' '}
          <button className="outline-btn" type="button" onClick={() => retry(n => n + 1)}>
            Retry catalog
          </button>
        </p>
      )}
      <div
        className="station-results"
        ref={resultsRef}
        role="group"
        aria-label="Matching stations"
        onKeyDown={event => {
          if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
          const buttons = Array.from(
            event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'),
          );
          const index = buttons.indexOf(event.target as HTMLButtonElement);
          if (index < 0) return;
          event.preventDefault();
          if (index === 0 && event.key === 'ArrowUp') inputRef.current?.focus();
          else buttons[index + (event.key === 'ArrowDown' ? 1 : -1)]?.focus();
        }}
      >
        {results.map(row => (
          <button
            className="station-result"
            key={row.id}
            type="button"
            disabled={Boolean(pending) || selectedId === row.id}
            onClick={() => void select(row.id)}
          >
            <MapPin size={17} />
            <span>
              <b>{row.name}</b>
              <small>
                {row.region} · {row.agency} · {row.stationId ?? row.id.slice(5)}
              </small>
            </span>
            {(selectedId === row.id || pending === row.id) && (
              <small>{selectedId === row.id ? 'Selected' : 'Opening…'}</small>
            )}
          </button>
        ))}
        {listing && <p>Searching stations…</p>}
        {!listing &&
          !results.length &&
          !unavailable.length &&
          !error &&
          !/^\d{8,15}$/.test(usgsId) && (
            <p>No matching stations. Try a waterway, city, or station ID.</p>
          )}
      </div>
      {results.length === 70 && (
        <p>Showing the first 70 matches. Add a state or station ID to narrow the results.</p>
      )}
    </div>
  );
}
