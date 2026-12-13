import type { PointerEvent } from 'react';
import type { paddlePhases } from './paddlePhases';
import { SectionHelp } from './SectionHelp';

type Props = {
  events: ReturnType<typeof paddlePhases>['events'];
  emptyMessage: string;
  duration: number;
  time: number;
  onSeek: (time: number) => void;
  onHold: () => void;
};

export function PhaseTimeline({ events, duration, time, onSeek, onHold, emptyMessage }: Props) {
  const position = (seconds: number) => `${Math.max(0, Math.min(100, seconds / (duration || 1) * 100))}%`;
  const format = (seconds: number) => `${seconds.toFixed(2)} 秒`;
  let latest: Props['events'][number] | undefined;
  for (const event of events) {
    if (event.time > time + 0.001) break;
    latest = event;
  }
  const describe = (event: Omit<Props['events'][number], 'start'>) =>
    `${event.type === 'entry' ? '入水' : '出水'} ${format(event.time)} · ${event.angle.toFixed(1)}°`;
  const movePlayhead = (event: PointerEvent<HTMLSpanElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const track = event.currentTarget.parentElement?.getBoundingClientRect();
    if (track?.width) onSeek(Math.max(0, Math.min(1, (event.clientX - track.left) / track.width)) * duration);
  };

  // 四條軌道整個區域和進度條一樣，可以點選或拖曳跳轉；點到標記時交給按鈕處理。
  const scrubTrack = (event: PointerEvent<HTMLDivElement>) => {
    if (event.type === 'pointerdown') {
      if (event.button !== 0 || (event.target as Element).closest('button, [role=slider]')) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      onHold();
    } else if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const track = event.currentTarget.querySelector('.phase-track')?.getBoundingClientRect();
    if (track?.width) onSeek(Math.max(0, Math.min(1, (event.clientX - track.left) / track.width)) * duration);
  };

  return (
    <section className="phase-timeline" aria-label="入水與回槳時間軸">
      <SectionHelp title="動作時間軸">
            <p>估算角度以水平為 0°，垂直為 90°。</p>
            <p>拖曳虛線或點選標記，即可跳到對應時間。</p>
          </SectionHelp>
      <div className="phase-timeline-rows" onPointerDown={scrubTrack} onPointerMove={scrubTrack}>
            {duration > 0 && <div className="phase-playhead-track">
              <span className="phase-drag-handle" role="slider" tabIndex={0} aria-label="動作時間軸播放位置"
                aria-valuemin={0} aria-valuemax={duration} aria-valuenow={Math.min(time, duration)} aria-valuetext={format(time)}
                style={{ left: position(time) }}
                onPointerDown={event => {
                  if (event.button !== 0) return;
                  event.currentTarget.setPointerCapture(event.pointerId);
                  onHold();
                }}
                onPointerMove={movePlayhead} onPointerUp={movePlayhead}
                onKeyDown={event => {
                  const target = event.key === 'Home' ? 0 : event.key === 'End' ? duration
                    : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? time - 0.1
                    : event.key === 'ArrowRight' || event.key === 'ArrowUp' ? time + 0.1 : null;
                  if (target === null) return;
                  event.preventDefault();
                  onSeek(target);
                }} />
            </div>}
            {(['entry', 'exit'] as const).map((type) => (
              <div className="phase-lane" key={type}>
                <span>{type === 'entry' ? '入水' : '出水'}</span>
                <div className="phase-track">
                  {events.filter((event) => event.type === type).map((event, index) => (
                    <button key={index} type="button" className={`phase-marker phase-${type}`}
                      style={{ left: position(event.time) }}
                      aria-label={describe(event)}
                      onClick={() => onSeek(event.time)}>
                      <span className="phase-tip" style={{ left: '50%', translate: `-${position(event.time)} 0` }}>{describe(event)}</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
            {(['exit', 'entry'] as const).map(type => {
              const label = type === 'exit' ? '水中' : '回槳';
              return (
                <div className="phase-lane" key={type}>
                  <span>{label}</span>
                  <div className="phase-track">
                    {events.map(event => {
                      const { start } = event;
                      if (!start || event.type !== type) return null;
                      const length = event.time - start.time;
                      const summary = `${label}持續 ${format(length)}`;
                      return (
                        <button type="button" key={start.time}
                          className={type === 'exit' ? 'phase-immersed' : 'phase-recovery'}
                          style={{ left: position(start.time), width: position(length) }}
                          aria-label={`${summary}，${describe(start)} 至 ${describe(event)}`}
                          onClick={() => onSeek(start.time)}>
                          <span className="phase-tip" style={{ left: '50%',
                            translate: `-${position(start.time + length / 2)} 0` }}>{summary}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
      </div>
      <div className="phase-lane phase-axis">
        <span />
        <div><span>0 秒</span><span>{format(time)}／{format(duration)}</span></div>
      </div>
          {events.length ? <div className="phase-current">
            {latest && <span>{describe(latest)}</span>}
            {latest?.start && <span>{latest.type === 'exit' ? '水中' : '回槳'}持續 {format(latest.time - latest.start.time)}</span>}
            {!latest && <span>拖曳虛線或點選標記回看</span>}
          </div> : <p className="phase-empty">{emptyMessage}</p>}
    </section>
  );
}
