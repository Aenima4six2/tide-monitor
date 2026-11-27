import { useState } from 'react';
import type { FormEvent } from 'react';
import { Camera } from 'lucide-react';
import { write } from '../../api/client.ts';
import { stamp } from '../../formatting/time.ts';
import { degrees } from '../../../shared/reports.ts';
import type { Report } from '../../../shared/reports.ts';
import { siteSelection, type Site } from '../../../shared/stations.ts';
import { Modal } from './Modal.tsx';
import { TimeField, readTime } from '../forms/TimeField.tsx';
import { encodePhoto } from '../../api/photo.ts';

export function LogEditorDialog({
  initialTime,
  report,
  site,
  close,
  saved,
}: {
  initialTime: number;
  report: Report | null;
  site: Site;
  close: () => void;
  saved: () => void;
}) {
  const [degree, setDegree] = useState<Report['degree']>(report?.degree ?? 'unspecified');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError('');
    const data = new FormData(event.currentTarget);
    try {
      const file = data.get('photo');
      const name = report ? `/api/reports/${report.id}` : '/api/reports';
      const chosen = readTime(data, 'time', site.timezone);
      const t = chosen === Math.floor(initialTime / 60_000) * 60_000 ? initialTime : chosen;
      await write(name, report ? 'PUT' : 'POST', {
        ...siteSelection(site),
        t,
        degree,
        depth: data.get('depth') ? Number(data.get('depth')) : null,
        onset: readTime(data, 'onset', site.timezone),
        peak: readTime(data, 'peak', site.timezone),
        dry: readTime(data, 'dry', site.timezone),
        notes: data.get('notes'),
        removePhoto: data.has('removePhoto'),
        photo: file instanceof File && file.size ? await encodePhoto(file) : null,
      });
      saved();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not save the observation.');
    } finally {
      setPending(false);
    }
  }
  return (
    <Modal title={report ? 'Edit Water Log entry' : 'Add Water Log entry'} close={close}>
      <form onSubmit={submit} className="form">
        <p>
          {site.name} · {stamp(initialTime, site.timezone)}
          <br />
          Available station readings are saved automatically.
        </p>
        <label className="field">
          Notes (optional)
          <textarea
            name="notes"
            rows={3}
            maxLength={2000}
            defaultValue={report?.notes}
            placeholder="Water reached the first fence post…"
          />
        </label>
        <label className="field photo-field">
          <span>
            <Camera size={17} /> Photograph (optional)
          </span>
          <input type="file" name="photo" accept="image/*" />
        </label>
        <details>
          <summary>Time and site conditions</summary>
          <div className="form-grid">
            <TimeField
              name="time"
              label="Observation time"
              original={initialTime}
              zone={site.timezone}
              required
            />
            <label className="field">
              Flooding extent
              <select
                value={degree}
                onChange={event => setDegree(event.target.value as Report['degree'])}
              >
                {Object.entries(degrees).map(([key, name]) => (
                  <option value={key} key={key}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {degree !== 'unspecified' && degree !== 'dry' && (
            <details
              open={report?.depth != null || !!(report?.onset || report?.peak || report?.dry)}
            >
              <summary>Optional depth and timing</summary>
              <div className="form-grid">
                <label className="field">
                  Approximate depth (inches)
                  <input
                    type="number"
                    name="depth"
                    min="0"
                    max="240"
                    step="0.1"
                    defaultValue={report?.depth ?? ''}
                  />
                </label>
                <TimeField
                  name="onset"
                  label="Water first reached the site"
                  original={report?.onset ?? null}
                  zone={site.timezone}
                />
                <TimeField
                  name="peak"
                  label="Water reached its peak"
                  original={report?.peak ?? null}
                  zone={site.timezone}
                />
                <TimeField
                  name="dry"
                  label="Site became dry"
                  original={report?.dry ?? null}
                  zone={site.timezone}
                />
              </div>
            </details>
          )}
        </details>
        {report?.photo && (
          <label className="check-field">
            <input type="checkbox" name="removePhoto" /> Remove current photograph
          </label>
        )}
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button className="outline-btn" type="button" onClick={close}>
            Cancel
          </button>
          <button className="solid-btn" disabled={pending} type="submit">
            {pending ? 'Saving…' : 'Save entry'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
