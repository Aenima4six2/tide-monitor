import { useEffect, useState } from 'react';
import type { LocalSite, Site } from '../../../shared/stations.ts';
import { get } from '../../api/client.ts';
import { selectStation } from '../../api/stations.ts';
import { StationGroupForm } from './StationGroupForm.tsx';
import { StationPicker } from './StationPicker.tsx';

export function LocationPicker({
  site,
  saved,
  close,
}: {
  site?: Site;
  close?: () => void;
  saved: (site: Site) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [groups, setGroups] = useState<LocalSite[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    const ctl = new AbortController();
    get<LocalSite[]>('/api/station-groups', { signal: ctl.signal })
      .then(setGroups)
      .catch(() => {
        if (!ctl.signal.aborted) setError('Could not load saved groups.');
      });
    return () => ctl.abort();
  }, []);
  if (editing)
    return <StationGroupForm site={site} saved={saved} cancel={() => setEditing(false)} />;
  return (
    <div className="form">
      <button className="outline-btn" type="button" onClick={() => setEditing(true)}>
        {site?.product === 'local' ? 'Edit station group' : 'Configure station group'}
      </button>
      {groups.length > 0 && (
        <div className="field">
          <strong>Saved station groups</strong>
          {groups.map(group => (
            <button
              key={group.id}
              type="button"
              className="station-result"
              disabled={site?.product === 'local' && group.id === site.id}
              onClick={() => {
                selectStation(group.id, true)
                  .then(saved)
                  .catch(e => setError(e.message));
              }}
            >
              {group.name} · {group.stationId}
            </button>
          ))}
        </div>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <StationPicker site={site} saved={saved} groups={groups} />
      {close && (
        <div className="dialog-actions">
          <button type="button" className="outline-btn" onClick={close}>
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}
