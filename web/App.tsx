import { useStationData } from './hooks/useStationData.ts';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Clock3, Waves } from 'lucide-react';
import { LocalOverview } from './pages/LocalOverview.tsx';
import { StationOverview } from './pages/StationOverview.tsx';
import { WaterLog } from './pages/WaterLog.tsx';
import { StationHistory } from './pages/StationHistory.tsx';
import { LocalHistory } from './pages/LocalHistory.tsx';
import { LogEditorDialog } from './components/dialogs/LogEditorDialog.tsx';
import { SettingsDialog } from './components/dialogs/SettingsDialog.tsx';
import { StationDialog } from './components/dialogs/StationDialog.tsx';
import { LocationPicker } from './components/forms/LocationPicker.tsx';
import { stamp } from './formatting/time.ts';
import type { Report } from '../shared/reports.ts';
import type { Site } from '../shared/stations.ts';
import { pageHash } from './navigation/pages.ts';
import { usePresentation } from './hooks/usePresentation.ts';
import { AppHeader } from './components/layout/AppHeader.tsx';
import { PageHeading } from './components/layout/PageHeading.tsx';

const SpacialView = lazy(() =>
  import('./pages/SpacialView.tsx').catch(() => ({
    default: () => (
      <div className="error-banner" role="alert">
        Spacial View could not load.
        <button className="outline-btn" onClick={() => window.location.reload()}>
          Reload Spacial View
        </button>
      </div>
    ),
  })),
);
export function App() {
  const { page, presentation, fullscreen, present, exitPresentation } = usePresentation();
  const [picker, setPicker] = useState(false);
  const [editor, setEditor] = useState<{ site: Site; t: number; report: Report | null } | null>(
    null,
  );
  function openLog(report: Report | null = null) {
    if (site) setEditor({ site, t: report?.t ?? Date.now(), report });
  }
  const [settingsSite, setSettingsSite] = useState<Site | null>(null);
  const [notice, setNotice] = useState('');
  const { site, data, gauge, archive, error, loading, live, load, selectSite } = useStationData(
    () => {
      setEditor(null);
      setSettingsSite(null);
      setPicker(false);
    },
  );
  const overview = page === 'overview';
  function saved(message: string) {
    setNotice(message);
    void load();
  }
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 4_000);
    return () => clearTimeout(timer);
  }, [notice]);
  function selectStation(next: Site) {
    selectSite(next);
    saved(`Now monitoring ${next.name}`);
  }
  if (!site)
    return (
      <main className="shell main setup">
        <div className="brand">
          <span className="brand-icon">
            <Waves size={23} />
          </span>
          Tide Monitor
        </div>
        {site === null ? (
          <section className="panel">
            <h1>Choose your monitoring station</h1>
            <p>This station will open by default each time you visit.</p>
            <LocationPicker saved={selectStation} />
          </section>
        ) : error ? (
          <div className="error-banner" role="alert">
            {error}
            <button className="outline-btn" onClick={() => void load()}>
              Retry
            </button>
          </div>
        ) : (
          <p role="status">Loading your station…</p>
        )}
      </main>
    );
  const stationArchive = archive?.site.id === site?.id ? archive : null;

  return (
    <div className={presentation ? 'app presentation' : 'app'}>
      <AppHeader
        page={page}
        presentation={presentation}
        fullscreen={fullscreen}
        live={live}
        present={present}
        exitPresentation={exitPresentation}
        openSettings={() => setSettingsSite(site)}
      />
      <main className="shell main">
        <PageHeading
          page={page}
          site={site}
          presentation={presentation}
          chooseStation={() => setPicker(true)}
          openLog={() => openLog()}
        />
        {error && (
          <div className="error-banner" role="alert">
            <span>{data || gauge ? 'Some data could not be refreshed.' : error}</span>
            <button className="outline-btn" onClick={() => void load()}>
              Retry
            </button>
          </div>
        )}
        {overview &&
          (site.product !== 'local' ? (
            <StationOverview
              refreshDashboard={() => void load(false)}
              waterLogHref={pageHash('water-log', presentation)}
              archive={stationArchive}
              key={site.id}
              site={site}
              data={gauge?.site.id === site.id ? gauge : null}
              settings={() => setSettingsSite(site)}
            />
          ) : (
            <LocalOverview
              key={site.id + '/' + (site.sourceRevision ?? '')}
              site={site}
              refreshDashboard={() => void load(false)}
              waterLogHref={pageHash('water-log', presentation)}
              archive={stationArchive}
              data={data}
              loading={loading}
              openSettings={() => setSettingsSite(site)}
            />
          ))}
        {page === 'history' &&
          (site.product !== 'local' ? (
            <StationHistory key={site.id} site={site} data={stationArchive} />
          ) : (
            <LocalHistory
              site={site}
              data={stationArchive?.history ?? null}
              recent={stationArchive?.recent}
              threshold={data?.settings.threshold ?? null}
            />
          ))}
        {page === 'water-log' && (
          <WaterLog data={stationArchive?.history ?? null} edit={openLog} site={site} />
        )}
        {page === 'spacial' && site && (
          <Suspense fallback={<p>Loading orbital view…</p>}>
            <SpacialView
              key={site.id + '/' + (site.product === 'local' ? (site.sourceRevision ?? '') : '')}
              site={site}
              local={data}
              gauge={gauge?.site.id === site.id ? gauge : null}
            />
          </Suspense>
        )}
        <footer>
          <span>
            <Clock3 size={15} /> {site ? site.timezone.replaceAll('_', ' ') : 'Station local time'}
            {(data || gauge) &&
              ` · Dashboard checked ${stamp((data ?? gauge)!.now, site?.timezone)}`}
          </span>
          {site && (
            <a href={site.url} target="_blank" rel="noreferrer">
              {site.agency} · Station details
            </a>
          )}
        </footer>
      </main>
      {editor && (
        <LogEditorDialog
          initialTime={editor.t}
          report={editor.report}
          site={editor.site}
          close={() => setEditor(null)}
          saved={() => {
            setEditor(null);
            location.hash = pageHash('water-log', presentation);
            saved('Entry saved');
          }}
        />
      )}
      {settingsSite && (
        <SettingsDialog
          site={settingsSite}
          groupSaved={selectStation}
          close={() => setSettingsSite(null)}
          saved={() => {
            setSettingsSite(null);
            saved('Settings saved');
          }}
        />
      )}
      {picker && <StationDialog site={site} close={() => setPicker(false)} saved={selectStation} />}
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </div>
  );
}
