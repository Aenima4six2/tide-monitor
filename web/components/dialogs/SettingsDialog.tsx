import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Settings2, Webhook } from 'lucide-react';
import { get, write } from '../../api/client.ts';
import { historyPeriods } from '../../../shared/retention.ts';
import type { Settings } from '../../../shared/settings.ts';
import { siteSelection, type Site } from '../../../shared/stations.ts';
import { StationGroupForm } from '../forms/StationGroupForm.tsx';
import { Modal } from './Modal.tsx';

const options: Record<keyof Settings['notifications'], string> = {
  threshold: 'Observed stage approaches my threshold',
  abnormal: 'Abnormally high entrance stage',
  anomaly: 'Reference astronomical tide anomaly',
  advisory: 'NWS flood and storm advisories',
  astronomical: 'Unusually high astronomical tides',
  forecast: 'Changes in forecast threshold severity',
};
export function SettingsDialog({
  site,
  groupSaved,
  close,
  saved,
}: {
  site: Site;
  groupSaved: (site: Site) => void;
  close: () => void;
  saved: () => void;
}) {
  const [editingGroup, setEditingGroup] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [mode, setMode] = useState<NonNullable<Settings['alertMode']>>('baseline');
  const [details, setDetails] = useState<{
    config: Settings;
    discordWebhook: string;
    retentionMonths: number;
    canManageStorage: boolean;
  } | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const ctl = new AbortController();
    setLoadError(false);
    get<NonNullable<typeof details>>('/api/settings?' + new URLSearchParams(siteSelection(site)), {
      signal: ctl.signal,
    })
      .then(result => {
        if (ctl.signal.aborted) return;
        setMode(result.config.alertMode ?? 'baseline');
        setDetails(result);
      })
      .catch(() => {
        if (!ctl.signal.aborted) setLoadError(true);
      });
    return () => ctl.abort();
  }, [attempt, site.id, site.product, site.product === 'local' ? site.sourceRevision : null]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!details) return;
    const { config } = details;
    setPending(true);
    setError('');
    const data = new FormData(event.currentTarget);
    try {
      const webhook = String(data.get('discord-webhook') ?? '').trim();
      await write('/api/settings', 'PUT', {
        ...siteSelection(site),
        alertMode: mode,
        threshold:
          mode === 'baseline'
            ? config.threshold
            : data.get('threshold')
              ? Number(data.get('threshold'))
              : null,
        margin: mode === 'baseline' ? config.margin : Number(data.get('margin')),
        anomaly: Number(data.get('anomaly')),
        notifications:
          mode === 'baseline'
            ? config.notifications
            : Object.fromEntries(Object.keys(options).map(key => [key, data.has(key)])),
        discordWebhook: data.has('disconnect-webhook')
          ? null
          : webhook === details?.discordWebhook
            ? undefined
            : webhook || null,
        retentionMonths:
          details?.canManageStorage && Number(data.get('retention')) !== details.retentionMonths
            ? Number(data.get('retention'))
            : undefined,
      });
      saved();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Settings could not be saved.');
    } finally {
      setPending(false);
    }
  }
  if (editingGroup)
    return (
      <Modal title="Station group" close={close}>
        <StationGroupForm site={site} saved={groupSaved} cancel={() => setEditingGroup(false)} />
      </Modal>
    );
  const groupButton = (
    <button type="button" className="outline-btn" onClick={() => setEditingGroup(true)}>
      {site.product === 'local' ? 'Edit station group' : 'Configure station group'}
    </button>
  );
  if (!details)
    return (
      <Modal title="Settings" close={close}>
        <div className="form">
          {groupButton}
          {loadError ? (
            <p role="alert">
              Settings could not be loaded.{' '}
              <button type="button" className="outline-btn" onClick={() => setAttempt(n => n + 1)}>
                Retry
              </button>
            </p>
          ) : (
            <p role="status">Loading settings…</p>
          )}
          <div className="dialog-actions">
            <button type="button" className="outline-btn" onClick={close}>
              Cancel
            </button>
          </div>
        </div>
      </Modal>
    );
  const { config } = details;
  const connected = Boolean(details.discordWebhook);
  return (
    <Modal title="Settings" close={close}>
      <form className="form" onSubmit={submit}>
        {groupButton}
        <label className="field">
          Notify me about
          <select value={mode} onChange={event => setMode(event.target.value as typeof mode)}>
            <option value="baseline">Only unusually elevated forecasts</option>
            <option value="custom">Custom alerts and thresholds</option>
          </select>
        </label>
        {mode === 'baseline' && (
          <p>
            {site.product === 'local'
              ? 'The entrance forecast is compared with the usual tide fitted to this gauge’s history.'
              : site.product === 'noaa'
                ? 'NOAA model guidance is compared with this station’s astronomical tide at the same time, when both are available.'
                : 'This gauge has no paired tide forecast and baseline. Forecast alerts are unavailable here.'}{' '}
            One notification per elevated episode.
          </p>
        )}
        <label className="field">
          {mode === 'baseline' ? 'Forecast above baseline (ft)' : 'Tide deviation alert (ft)'}
          <input
            name="anomaly"
            required
            type="number"
            min="0.1"
            max="20"
            step="0.01"
            defaultValue={config.anomaly}
          />
        </label>
        {mode === 'custom' && (
          <>
            <div className="form-lead">
              <Settings2 size={18} />
              <strong>Water level thresholds</strong>
            </div>
            <label className="field">
              Site reference · {site.product === 'local' ? 'entrance gauge' : site.stationId}, ft{' '}
              {site.datum}
              <input
                type="number"
                name="threshold"
                min="-1000"
                max="10000"
                step="0.01"
                defaultValue={config.threshold ?? ''}
                placeholder="Enter a level after an observation"
              />
            </label>
            <div className="form-grid">
              <label className="field">
                Alert margin below threshold (ft)
                <input
                  name="margin"
                  required
                  type="number"
                  min="0.05"
                  max="20"
                  step="0.01"
                  defaultValue={config.margin}
                />
              </label>
            </div>
          </>
        )}
        <div className="form-lead">
          <Webhook size={18} />
          <strong>Discord notifications</strong>
          <span className="caption">
            {connected ? 'Webhook configured' : 'No webhook configured'}
          </span>
        </div>
        <label className="field">
          Discord channel webhook URL
          <input
            type="text"
            inputMode="url"
            defaultValue={details.discordWebhook}
            name="discord-webhook"
            autoComplete="off"
            maxLength={512}
            placeholder={'https://discord.com/api/webhooks/…'}
          />
        </label>
        <p>
          Copy the webhook URL from the channel’s Integrations settings. One webhook receives alerts
          for this account’s active station.
        </p>
        {connected && (
          <label className="check-field">
            <input type="checkbox" name="disconnect-webhook" /> Disconnect Discord webhook
          </label>
        )}
        {mode === 'custom' && (
          <div className="check-list">
            {Object.entries(options)
              .filter(
                ([key]) =>
                  site.product === 'local' ||
                  (!['abnormal', 'astronomical'].includes(key) &&
                    (site.product === 'noaa' || !['anomaly', 'forecast'].includes(key))),
              )
              .map(([key, label]) => (
                <label className="check-field" key={key}>
                  <input
                    type="checkbox"
                    name={key}
                    defaultChecked={config.notifications[key as keyof Settings['notifications']]}
                  />{' '}
                  {site.product !== 'local' && key === 'anomaly'
                    ? 'Same-station astronomical tide anomaly'
                    : label}
                </label>
              ))}
          </div>
        )}
        {details?.canManageStorage && (
          <label className="field">
            Keep downloaded water-level history
            <select name="retention" defaultValue={details.retentionMonths}>
              {historyPeriods.map(n => (
                <option key={n} value={n}>
                  {n === 0
                    ? 'All history'
                    : n >= 12
                      ? n / 12 === 1
                        ? '1 year'
                        : n / 12 + ' years'
                      : n === 1
                        ? '1 month'
                        : n + ' months'}
                </option>
              ))}
            </select>
            <span className="caption">
              Applies to all stations and accounts. Saving a shorter period removes older downloaded
              readings and archive summaries. Water Log entries, photos, and saved snapshots are
              kept.
            </span>
          </label>
        )}
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="outline-btn" onClick={close}>
            Cancel
          </button>
          <button className="solid-btn" type="submit" disabled={pending}>
            {pending ? 'Saving…' : 'Save settings'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
