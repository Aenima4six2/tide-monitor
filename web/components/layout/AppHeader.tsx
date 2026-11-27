import { Maximize, Minimize, Settings2, Waves } from 'lucide-react';
import { pages, pageHash } from '../../navigation/pages.ts';
import type { PageId } from '../../navigation/pages.ts';

export function AppHeader({
  page,
  presentation,
  fullscreen,
  live,
  present,
  exitPresentation,
  openSettings,
}: {
  page: PageId;
  presentation: boolean;
  fullscreen: boolean;
  live: boolean;
  present: () => void;
  exitPresentation: () => void;
  openSettings: () => void;
}) {
  return (
    <header className="topbar">
      <div className="shell bar-inner">
        <a className="brand" href={pageHash('overview', presentation)}>
          <span className="brand-icon">
            <Waves size={23} />
          </span>
          <span>Tide Monitor</span>
        </a>
        {!presentation && (
          <nav aria-label="Primary navigation">
            {pages.map(({ id, label, icon: Icon }) => (
              <a key={id} href={`#${id}`} aria-current={page === id ? 'page' : undefined}>
                <Icon size={18} />
                <span>{label}</span>
              </a>
            ))}
          </nav>
        )}
        <div className="bar-tools">
          {presentation && (
            <select
              className="tv-view"
              aria-label="TV view"
              value={page}
              onChange={event => {
                location.hash = pageHash(event.target.value as PageId, true);
              }}
            >
              {pages.map(({ id, label }) => (
                <option value={id} key={id}>
                  {label}
                </option>
              ))}
            </select>
          )}
          <span className={`live-indicator ${live ? 'online' : ''}`}>
            <i />
            {live ? 'Live updates' : 'Periodic updates'}
          </span>
          {presentation && !fullscreen && document.fullscreenEnabled && (
            <button
              className="settings-btn"
              aria-label="Enter fullscreen"
              title="Enter fullscreen"
              type="button"
              onClick={present}
            >
              <Maximize size={18} />
            </button>
          )}
          <button
            className="settings-btn"
            aria-label={presentation ? 'Exit TV mode' : 'TV mode'}
            title={presentation ? 'Exit TV mode' : 'TV mode'}
            type="button"
            onClick={presentation ? exitPresentation : present}
          >
            {presentation ? <Minimize size={18} /> : <Maximize size={18} />}
          </button>
          {!presentation && (
            <button
              className="settings-btn"
              aria-label="Settings"
              title="Settings"
              type="button"
              onClick={openSettings}
            >
              <Settings2 size={19} />
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
