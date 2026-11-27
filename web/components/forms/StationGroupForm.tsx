import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { groupRoles, roleLabels } from '../../../shared/stations.ts';
import type { GroupRole, GroupSources, Site, StationOption } from '../../../shared/stations.ts';
import { get, write } from '../../api/client.ts';

const hints: Record<GroupRole, string> = {
  stage: 'NWS gauge reporting water level in MHHW',
  usgs: 'USGS gage-height station',
  reference: 'NOAA water-level station reporting NAVD88',
  tides: 'NOAA tide prediction station',
  weather: 'NWS airport weather station (four-letter ICAO ID)',
};
const empty: GroupSources = { stage: '', usgs: '', reference: '', tides: '', weather: '' };

function SourceField({
  role,
  value,
  stage,
  change,
}: {
  role: GroupRole;
  value: string;
  stage: string;
  change: (id: string) => void;
}) {
  const list = useId();
  const field = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<StationOption[]>([]);
  const [status, setStatus] = useState('');
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!field.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  useEffect(() => {
    setResults([]);
    setStatus('');
    if (!open || (!value && (role !== 'weather' || !stage))) return;
    const ctl = new AbortController();
    const timer = setTimeout(async () => {
      setStatus('Searching…');
      try {
        const params = new URLSearchParams({ role, q: value });
        if (role === 'weather' && /^[A-Z0-9]{5}$/i.test(stage))
          params.set('stage', stage.toUpperCase());
        const rows = await get<StationOption[]>('/api/station-groups/options?' + params, {
          signal: ctl.signal,
        });
        if (!ctl.signal.aborted) {
          setResults(rows);
          setStatus(rows.length ? '' : 'No matching stations.');
        }
      } catch {
        if (!ctl.signal.aborted) setStatus('Station search is unavailable. You can enter an ID.');
      }
    }, 220);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [open, role, stage, value]);
  return (
    <div
      className="group-source"
      ref={field}
      onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget))
          setOpen(false);
      }}
    >
      <label className="field">
        {roleLabels[role]}
        <span className="caption">{hints[role]}</span>
        <input
          required
          autoComplete="off"
          maxLength={100}
          aria-controls={open ? list : undefined}
          value={value}
          placeholder={
            role === 'weather'
              ? 'Search nearby or enter an airport ID'
              : 'Search by name or enter a station ID'
          }
          onFocus={() => setOpen(true)}
          onChange={event => {
            change(event.target.value);
            setOpen(true);
          }}
          onKeyDown={event => {
            if (open && event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              setOpen(false);
            }
            if (open && event.key === 'ArrowDown') {
              event.preventDefault();
              document.getElementById(list)?.querySelector('button')?.focus();
            }
          }}
        />
      </label>
      {open && (
        <div id={list}>
          {status && <small role="status">{status}</small>}
          {results.length > 0 && (
            <div
              className="station-results"
              role="group"
              aria-label={roleLabels[role] + ' matches'}
            >
              {results.slice(0, 30).map(row => (
                <button
                  type="button"
                  className="station-result"
                  key={row.id}
                  onClick={() => {
                    change(row.stationId ?? row.id);
                    setOpen(false);
                  }}
                >
                  <span>
                    <b>{row.name}</b>
                    <small>
                      {[row.region, row.stationId ?? row.id].filter(Boolean).join(' · ')}
                    </small>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function StationGroupForm({
  site,
  saved,
  cancel,
}: {
  site?: Site;
  saved: (site: Site) => void;
  cancel: () => void;
}) {
  const current = site?.product === 'local' ? site : null;
  const [name, setName] = useState(current?.name ?? '');
  const [sources, setSources] = useState<GroupSources>(
    current?.sources ?? { ...empty, stage: site?.product === 'nws' ? site.stationId : '' },
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError('');
    try {
      const ids = Object.fromEntries(
        groupRoles.map(role => [role, sources[role].trim().toUpperCase()]),
      );
      saved(
        await write<Site>('/api/station-group', 'PUT', {
          site: site?.id ?? null,
          revision: current?.sourceRevision ?? null,
          name,
          sources: ids,
        }),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save the station group.');
    } finally {
      setPending(false);
    }
  }
  return (
    <form className="form" onSubmit={submit}>
      <p>
        Choose the source for each role. The primary gauge anchors your Water Log and flood
        threshold.
      </p>
      <label className="field">
        Group name
        <input required maxLength={100} value={name} onChange={e => setName(e.target.value)} />
      </label>
      {groupRoles.map(role => (
        <SourceField
          key={role}
          role={role}
          value={sources[role]}
          stage={sources.stage}
          change={id => setSources(current => ({ ...current, [role]: id }))}
        />
      ))}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <button type="button" className="outline-btn" onClick={cancel}>
          Cancel
        </button>
        <button type="submit" className="solid-btn" disabled={pending}>
          {pending ? 'Checking stations…' : 'Save station group'}
        </button>
      </div>
    </form>
  );
}
