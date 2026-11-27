import { useId, useRef } from 'react';
import { Info } from 'lucide-react';

export function SectionInfo({ title, children }: { title: string; children: string }) {
  const id = useId();
  const popover = useRef<HTMLSpanElement>(null);
  return (
    <span className="section-info">
      <button
        type="button"
        className="info-button"
        aria-label={`About ${title}`}
        popoverTarget={id}
        onClick={event => {
          const rect = event.currentTarget.getBoundingClientRect();
          const panel = popover.current;
          if (!panel) return;
          const width = Math.min(300, window.innerWidth - 26);
          panel.style.left =
            Math.max(13, Math.min(rect.left, window.innerWidth - width - 13)) + 'px';
          panel.style.top = Math.min(rect.bottom + 6, window.innerHeight - 190) + 'px';
        }}
      >
        <Info size={16} />
      </button>
      <span className="info-popover" ref={popover} id={id} popover="auto">
        <strong>{title}</strong>
        <span>{children}</span>
        <button
          type="button"
          popoverTarget={id}
          popoverTargetAction="hide"
          aria-label="Close explanation"
        >
          Close
        </button>
      </span>
    </span>
  );
}
