import { Activity, History as HistoryIcon, NotebookPen, Orbit } from 'lucide-react';

export const pages = [
  { id: 'overview', label: 'Overview', icon: Activity },
  { id: 'history', label: 'History', icon: HistoryIcon },
  { id: 'water-log', label: 'Water log', icon: NotebookPen },
  { id: 'spacial', label: 'Spacial View', icon: Orbit },
] as const;
export type PageId = (typeof pages)[number]['id'];
export function pageHash(page: PageId, presentation: boolean) {
  if (!presentation) return '#' + page;
  return page === 'overview' ? '#tv' : '#tv/' + page;
}
export function currentView() {
  const hash = location.hash;
  const presentation = hash === '#tv' || hash.startsWith('#tv/');
  const id = presentation ? hash.slice(4) : hash.slice(1);
  const page =
    id === 'field-log' ? 'water-log' : (pages.find(page => page.id === id)?.id ?? 'overview');
  return { page, presentation };
}
