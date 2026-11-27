import express from 'express';
import type { Settings } from '../../shared/settings.ts';
import { saveSettings, settings } from '../storage/settings.ts';
import { historyPeriods } from '../../shared/retention.ts';
import { accounts } from '../accounts.ts';
import { retentionMonths } from '../storage/retention.ts';
import { activeWebhook, webhookUrl } from '../alerts/discord.ts';
import { publish } from '../events.ts';
import { accountOf } from '../middleware/account.ts';
import { siteOf, matchesSelected } from '../middleware/selectedSite.ts';
import { bounded } from './validation.ts';
import { siteSelection } from '../../shared/stations.ts';

export const settingsRouter = express.Router();
settingsRouter.get('/settings', (req, res) => {
  const selected = siteSelection(siteOf(res));
  if (
    req.query.site !== undefined &&
    (req.query.site !== selected.site || req.query.revision !== selected.revision)
  ) {
    res.status(409).json({ error: 'The monitoring station changed. Reopen settings.' });
    return;
  }
  const account = accountOf(res);
  res.json({
    config: settings(account.id, selected.site),
    discordWebhook: activeWebhook(account)?.href ?? '',
    retentionMonths: retentionMonths(),
    canManageStorage: account.id === 'primary',
  });
});
settingsRouter.put('/settings', (req, res) => {
  if (!matchesSelected(req, res)) return;
  const { threshold, margin, anomaly, notifications, discordWebhook } = req.body ?? {};
  if (
    (threshold !== null && !bounded(threshold, -1000, 10000)) ||
    !bounded(margin, 0.05, 20) ||
    !bounded(anomaly, 0.1, 20) ||
    !notifications ||
    ['threshold', 'abnormal', 'anomaly', 'advisory', 'astronomical', 'forecast'].some(
      key => typeof notifications[key] !== 'boolean',
    )
  ) {
    res.status(400).json({ error: 'Check the threshold, alert margin, and anomaly values.' });
    return;
  }
  const prefs: Settings['notifications'] = {
    threshold: notifications.threshold,
    abnormal: notifications.abnormal,
    anomaly: notifications.anomaly,
    advisory: notifications.advisory,
    astronomical: notifications.astronomical,
    forecast: notifications.forecast,
  };
  const mode = req.body.alertMode ?? settings(accountOf(res).id, siteOf(res).id).alertMode;
  if (mode !== undefined && mode !== 'baseline' && mode !== 'custom') {
    res.status(400).json({ error: 'Choose a supported alert mode.' });
    return;
  }
  const record: Settings = {
    threshold,
    margin,
    anomaly,
    alertMode: mode ?? 'baseline',
    notifications: prefs,
  };
  const url = webhookUrl(discordWebhook);
  if (discordWebhook !== undefined && discordWebhook !== null && !url) {
    res
      .status(400)
      .json({ error: 'Use an incoming webhook URL copied from the Discord channel settings.' });
    return;
  }
  const account = accountOf(res);
  const months = req.body.retentionMonths;
  if (months !== undefined && (account.id !== 'primary' || !historyPeriods.includes(months))) {
    res
      .status(account.id === 'primary' ? 400 : 403)
      .json({ error: 'Choose a supported installation history period as the primary account.' });
    return;
  }
  const changedStorage = months !== undefined && months !== retentionMonths();
  saveSettings(
    account.id,
    siteOf(res).id,
    record,
    discordWebhook === undefined ? undefined : (url?.href ?? null),
    months,
  );
  res.json(record);
  for (const target of changedStorage ? accounts : [account]) publish(target.id, 'all');
});
