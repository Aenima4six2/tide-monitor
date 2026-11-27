import { ChevronDown, MapPin, Plus } from 'lucide-react';
import type { Site } from '../../../shared/stations.ts';
import type { PageId } from '../../navigation/pages.ts';

export function PageHeading({
  page,
  presentation,
  site,
  chooseStation,
  openLog,
}: {
  page: PageId;
  presentation: boolean;
  site: Site;
  chooseStation: () => void;
  openLog: () => void;
}) {
  const overview = page === 'overview';
  return (
    <div className={`page-heading ${overview ? 'coastal-hero' : ''}`}>
      <div>
        <button
          className="location"
          aria-label="Choose a monitoring station"
          type="button"
          onClick={chooseStation}
        >
          <MapPin size={15} /> {site.name + ' · ' + site.region} <ChevronDown size={15} />
        </button>
        <h1>
          {overview
            ? 'Tide & flood monitoring'
            : page === 'history'
              ? 'Water level history'
              : page === 'spacial'
                ? 'Spacial View'
                : 'Water log'}
        </h1>
        <p>
          {overview
            ? `${site.agency} · ${site.stationId}`
            : page === 'history'
              ? 'Station records and logged flood observations'
              : page === 'spacial'
                ? 'Earth, Moon, and Sun at your station'
                : 'Saved readings, notes, and photos'}
        </p>
      </div>
      {(!presentation || page === 'water-log') && (
        <button className="solid-btn" type="button" onClick={openLog}>
          <Plus size={18} /> Add log entry
        </button>
      )}
    </div>
  );
}
