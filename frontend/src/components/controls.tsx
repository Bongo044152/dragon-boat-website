import { useState, type InputHTMLAttributes, useId, type ReactNode, useEffect, useRef, type PointerEvent } from 'react';
import { MAX_SPEED, MIN_SPEED } from './uploadPlan';

// 版面共用的控制項。外觀在 styles/workbench.css

export function Switch(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  return <input type="checkbox" role="switch" className="switch" {...props} />;
}

export function Segmented<T extends string | number>({ label, value, options, onChange }: {
  label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map(([key, text]) => (
        <button key={key} type="button" aria-pressed={key === value} onClick={() => onChange(key)}>{text}</button>
      ))}
    </div>
  );
}

// 有 unit 時，數值可以直接打字（整數）；否則只顯示 text
export function Slider({ label, value, min, max, step = 1, text, unit, onChange }: {
  label: string; value: number; min: number; max: number; step?: number; text?: string; unit?: string;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft && Number.isFinite(Number(draft))) onChange(Math.max(min, Math.min(max, Math.round(Number(draft)))));
    setDraft(null);
  };
  return (
    <div className="field">
      <span className="field-label">{label}
        {unit === undefined ? <span>{text ?? value}</span> : <span>
          <input className="number" inputMode="numeric" autoComplete="off" aria-label={`${label}（${unit}）`} value={draft ?? value}
            onFocus={event => event.currentTarget.select()} onBlur={commit}
            onChange={event => setDraft(event.currentTarget.value)}
            onKeyDown={event => {
              if (event.key === 'Enter') { event.currentTarget.blur(); return; }
              if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
              // 上下鍵加減，Shift 一次 10
              event.preventDefault();
              const from = draft && Number.isFinite(Number(draft)) ? Math.round(Number(draft)) : value;
              const move = (event.key === 'ArrowUp' ? 1 : -1) * (event.shiftKey ? 10 : step);
              setDraft(null);
              onChange(Math.max(min, Math.min(max, from + move)));
            }} />
          {unit}
        </span>}
      </span>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value}
        onChange={event => { setDraft(null); onChange(event.currentTarget.valueAsNumber); }} />
    </div>
  );
}

const palette = ['#ffffff', '#fff02d', '#ffb45c', '#ff4c4c', '#36e0db', '#78f2da', '#5fa8ff', '#06131f'];

// 上傳到看到結果之間的每一步，讓使用者知道還剩幾步
export function Steps({ steps, current }: { steps: string[]; current: string }) {
  const at = steps.indexOf(current);
  return (
    <ol className="steps" aria-label="處理進度">
      {steps.map((name, index) => (
        <li key={name} className={index < at ? 'is-done' : index === at ? 'is-current' : undefined}
          aria-current={index === at ? 'step' : undefined}>{name}</li>
      ))}
    </ol>
  );
}

// 常用色一點就換，最後一格可任意選色
export function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (color: string) => void }) {
  return (
    <fieldset className="field">
      <legend>{label}</legend>
      <div className="swatches">
        {palette.map(color => (
          <button key={color} type="button" className="swatch" style={{ background: color }}
            aria-label={`${label} ${color}`} aria-pressed={color === value} onClick={() => onChange(color)} />
        ))}
        <button type="button" className="swatch swatch-none" aria-label={`${label} 不顯示`} title="不顯示"
          aria-pressed={value === 'transparent'} onClick={() => onChange('transparent')} />
        <input type="color" className="swatch-custom" aria-label={`${label}：自訂顏色`} title="自訂顏色" value={value === 'transparent' ? '#ffffff' : value}
          onChange={event => onChange(event.currentTarget.value)} />
      </div>
    </fieldset>
  );
}

const speedChoices = [0.25, 0.5, 1, 1.5, 2, 4];
const speedStep = 0.05;

// 常用倍速用分段按鈕；下面的 − 滑桿 ＋ 做細調（每按一下 0.05）
export function SpeedControl({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const set = (next: number) => onChange(Math.round(Math.max(MIN_SPEED, Math.min(MAX_SPEED, next)) * 100) / 100);
  return (
    <div className="speed-control">
      <Segmented label="常用倍速" value={value} onChange={set}
        options={speedChoices.map(choice => [choice, choice === 1 ? '原速' : `${choice}×`] as const)} />
      <div className="speed-slider">
        <button type="button" aria-label={`減 ${speedStep} 倍`} disabled={value <= MIN_SPEED} onClick={() => set(value - speedStep)}>−</button>
        <input type="range" aria-label="倍速" min={MIN_SPEED} max={MAX_SPEED} step={speedStep} value={value}
          aria-valuetext={`${value.toFixed(2)} 倍`} onChange={event => set(Number(event.currentTarget.value))} />
        <button type="button" aria-label={`加 ${speedStep} 倍`} disabled={value >= MAX_SPEED} onClick={() => set(value + speedStep)}>+</button>
        <output>{value.toFixed(2)}×</output>
      </div>
    </div>
  );
}

// 說明文字收在 (?) 裡：滑鼠移上去先看一眼，點一下固定開著，再點一下、點別處或按 Esc 關掉
export function Help({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const leaving = useRef(0);
  const [state, setState] = useState<'closed' | 'hover' | 'pinned'>('closed');
  const open = state !== 'closed';

  useEffect(() => {
    const box = pop.current!;
    if (!open) return;
    box.showPopover();
    const at = button.current!.getBoundingClientRect();
    const below = at.bottom + 6;
    box.style.top = `${below + box.offsetHeight > innerHeight - 8 ? Math.max(8, at.top - box.offsetHeight - 6) : below}px`;
    box.style.left = `${Math.min(Math.max(8, at.left + at.width / 2 - box.offsetWidth / 2), innerWidth - box.offsetWidth - 8)}px`;
    const close = () => setState('closed');
    const outside = (event: Event) => {
      const target = event.target as Node;
      if (!box.contains(target) && !button.current!.contains(target)) close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault(); // 在對話框裡時只關說明，不連對話框一起關
      close();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape, true);
    window.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', escape, true);
      window.removeEventListener('scroll', close, true);
      box.hidePopover();
    };
  }, [open]);
  useEffect(() => () => window.clearTimeout(leaving.current), []);

  // 觸控沒有 hover，只走點擊；離開時稍等一下，指標才移得進說明框
  const enter = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse') return;
    window.clearTimeout(leaving.current);
    setState(current => current === 'closed' ? 'hover' : current);
  };
  const leave = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse') return;
    leaving.current = window.setTimeout(() => setState(current => current === 'hover' ? 'closed' : current), 150);
  };

  return (
    <>
      <button ref={button} type="button" className="help" aria-label={`${label}說明`} aria-expanded={open} aria-controls={id}
        onPointerEnter={enter} onPointerLeave={leave}
        onClick={() => setState(current => current === 'pinned' ? 'closed' : 'pinned')}>?</button>
      <div ref={pop} id={id} popover="manual" className="help-pop" onPointerEnter={enter} onPointerLeave={leave}
        onClick={event => event.preventDefault()}>{children}</div>
    </>
  );
}

export const PlayIcon = ({ playing }: { playing: boolean }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">
    <path d={playing ? 'M7 5h4v14H7zM13 5h4v14h-4z' : 'M8 5v14l11-7z'} />
  </svg>
);
