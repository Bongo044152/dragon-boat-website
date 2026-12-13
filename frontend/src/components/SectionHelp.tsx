import { useEffect, useRef, useState, type ReactNode } from 'react';

export function SectionHelp({ title, children }: { title: string; children: ReactNode }) {
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const open = hovered || pinned;
  const close = () => { setHovered(false); setPinned(false); };
  const help = useRef<HTMLDetailsElement>(null);

  // 滑鼠移上去就顯示；點一下固定住，再點一下關閉。點旁邊也關。用 document 監聽，不依賴按鈕是否拿得到焦點。
  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!help.current?.contains(event.target as Node)) close();
    };
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  return (
    <div className="section-help-heading">
      <h3>{title}</h3>
      <details ref={help} className={`phase-help${open ? ' is-open' : ''}${pinned ? ' is-pinned' : ''}`} open
        onPointerEnter={event => { if (event.pointerType === 'mouse') setHovered(true); }}
        onPointerLeave={() => setHovered(false)}>
        <summary aria-label={title + '說明'} aria-expanded={open} onClick={event => { event.preventDefault(); if (pinned) close(); else setPinned(true); }}>?</summary>
        <div className="help-popup">{children}</div>
      </details>
    </div>
  );
}
