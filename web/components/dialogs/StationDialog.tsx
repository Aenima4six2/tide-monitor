import type { Site } from '../../../shared/stations.ts';
import { Modal } from './Modal.tsx';
import { LocationPicker } from '../forms/LocationPicker.tsx';

export function StationDialog({
  site,
  close,
  saved,
}: {
  site: Site;
  close: () => void;
  saved: (value: Site) => void;
}) {
  return (
    <Modal title="Choose a monitoring station" close={close}>
      <LocationPicker site={site} saved={saved} close={close} />
    </Modal>
  );
}
