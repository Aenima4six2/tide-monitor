import { useEffect, useState } from 'react';
import { pageHash, currentView } from '../navigation/pages.ts';

export function usePresentation() {
  const [{ page, presentation }, setView] = useState(currentView);
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    const sync = () => {
      const view = currentView();
      setView(view);
      if (!view.presentation && document.fullscreenElement === document.documentElement) {
        void document.exitFullscreen().catch(() => {});
      }
    };
    addEventListener('hashchange', sync);
    return () => removeEventListener('hashchange', sync);
  }, []);
  useEffect(() => {
    function syncFullscreen() {
      const active = document.fullscreenElement === document.documentElement;
      setFullscreen(active);
      const view = currentView();
      if (!active && view.presentation) location.replace(pageHash(view.page, false));
    }
    function escape(event: KeyboardEvent) {
      const view = currentView();
      if (
        event.key === 'Escape' &&
        view.presentation &&
        !document.fullscreenElement &&
        !event.defaultPrevented &&
        !document.querySelector('dialog[open], [popover]:popover-open')
      ) {
        location.replace(pageHash(view.page, false));
      }
    }
    document.addEventListener('fullscreenchange', syncFullscreen);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreen);
      document.removeEventListener('keydown', escape);
    };
  }, []);
  function present() {
    location.hash = pageHash(page, true);
    void document.documentElement.requestFullscreen?.().catch(() => {});
  }
  function exitPresentation() {
    location.replace(pageHash(page, false));
  }
  return { page, presentation, fullscreen, present, exitPresentation };
}
