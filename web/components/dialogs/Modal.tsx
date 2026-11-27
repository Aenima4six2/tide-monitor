import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby="dialog-title" onCancel={close}>
      <div className="dialog-head">
        <h2 id="dialog-title">{title}</h2>
      </div>
      {children}
    </dialog>
  );
}
