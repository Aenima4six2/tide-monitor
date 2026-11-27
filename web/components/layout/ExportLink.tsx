import { Download } from 'lucide-react';
import type { Site } from '../../../shared/stations.ts';

export function ExportLink({
  file,
  site,
  children,
}: {
  file: string;
  site: Site;
  children: string;
}) {
  const identity = new URLSearchParams({
    site: site.id,
    product: site.product,
    revision: site.product === 'local' ? (site.sourceRevision ?? '') : '',
  });
  return (
    <a className="outline-btn" href={`/api/export/${file}?${identity}`}>
      <Download size={16} />
      {children}
    </a>
  );
}
