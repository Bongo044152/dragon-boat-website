import { useState, type ReactNode } from 'react';

export function SectionHelp({ title, children }: { title: string; children: ReactNode }) {
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  function close() {
    setHovered(false);
    setPinned(false);
  }
  return (
    <div className="section-help-heading">
      <h3>{title}</h3>
      <details className="phase-help" open={hovered || pinned}
        onPointerEnter={event => { if (event.pointerType === 'mouse') setHovered(true); }}
        onPointerLeave={() => setHovered(false)}
        onBlur={close}
        onKeyDown={event => { if (event.key === 'Escape') close(); }}>
        <summary aria-label={title + '說明'} onClick={event => {
          event.preventDefault();
          if (pinned) close();
          else setPinned(true);
        }}>?</summary>
        <p>{children}</p>
      </details>
    </div>
  );
}
