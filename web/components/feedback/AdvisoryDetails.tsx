import { useState } from 'react';
import { write } from '../../api/client.ts';
import type { Advisory } from '../../../shared/water.ts';
import { siteSelection, type Site } from '../../../shared/stations.ts';
import { Modal } from '../dialogs/Modal.tsx';
import { stamp } from '../../formatting/time.ts';

export function AdvisoryDetails({
  alert,
  zone,
  close,
  site,
  cleared,
  delayed,
  superseded,
}: {
  alert: Advisory;
  zone?: string;
  close: () => void;
  site: Site;
  cleared: () => void;
  delayed: boolean;
  superseded: boolean;
}) {
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  async function dismiss() {
    setPending(true);
    try {
      await write('/api/advisories/dismiss', 'POST', {
        ...siteSelection(site),
        version: alert.version,
      });
      close();
      cleared();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not clear this advisory.');
      setPending(false);
    }
  }
  return (
    <Modal title={alert.event} close={close}>
      <div className="advisory-detail">
        {superseded ? (
          <p role="alert">
            This advisory has changed or is no longer listed. Close it to see current advisories.
          </p>
        ) : delayed ? (
          <p role="status">The latest advisory update could not be retrieved.</p>
        ) : null}
        <div className="notice-time">
          {alert.sender ?? 'National Weather Service'} · Until {stamp(alert.ends, zone)}
        </div>
        {alert.area && (
          <p>
            <strong>Area</strong>
            <br />
            {alert.area}
          </p>
        )}
        <p>{alert.headline}</p>
        {alert.description && <p className="advisory-text">{alert.description}</p>}
        {alert.instruction && (
          <p className="advisory-text">
            <strong>Recommended action</strong>
            <br />
            {alert.instruction}
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="dialog-actions">
          <button className="outline-btn" onClick={close}>
            Cancel
          </button>
          <button
            type="button"
            className="solid-btn"
            disabled={pending || superseded}
            onClick={() => void dismiss()}
          >
            Clear advisory
          </button>
        </div>
      </div>
    </Modal>
  );
}
