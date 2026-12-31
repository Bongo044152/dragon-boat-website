import { useEffect, useRef, type PointerEvent } from 'react';
import type { paddlePhases } from './paddlePhases';
import type { Stroke } from './strokeMetrics';

type Props = {
  strokes: Stroke[];
  events: ReturnType<typeof paddlePhases>['events'];
  duration: number; time: number; emptyMessage: string;
  onSeek: (time: number) => void;
  onHold: () => void;
  onFix: () => void;
};

const minStrokeWidth = 40; // px，一槳至少這麼寬才點得到、放得下槳號

// 一槳一格：實色是拉槳、淡色是回槳。影片長就左右捲動，跟著播放位置走
export function StrokeTimeline({ strokes, events, duration, time, emptyMessage, onSeek, onHold, onFix }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; moved: boolean } | null>(null);
  const periods = strokes.map(stroke => stroke.end - stroke.start).sort((a, b) => a - b);
  const width = periods.length ? duration * minStrokeWidth / periods[periods.length >> 1] : 0;
  const percent = (seconds: number) => `${seconds / (duration || 1) * 100}%`;
  let current = -1;
  while (current + 1 < strokes.length && strokes[current + 1].start <= time + 0.0001) current++;

  useEffect(() => {
    const element = scroller.current;
    if (!element || !duration || element.scrollWidth <= element.clientWidth) return;
    const head = time / duration * element.scrollWidth;
    if (head < element.scrollLeft + element.clientWidth * 0.1 || head > element.scrollLeft + element.clientWidth * 0.9) {
      element.scrollLeft = head - element.clientWidth * 0.3;
    }
  }, [time, duration, width]);

  const timeAt = (event: PointerEvent<HTMLDivElement>) => {
    const area = event.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(1, (event.clientX - area.left) / area.width)) * duration;
  };

  // 點實色跳到那一槳的拉槳開頭，點淡色跳到回槳開頭；稍微往後一點，階段才不會停在交界前
  const jump = (at: number) => {
    const stroke = strokes.find(item => at >= item.start && at < item.end);
    if (!stroke) { onSeek(at); return; }
    const turn = stroke.start + stroke.drive / 1000;
    onSeek((at < turn ? stroke.start : turn) + 0.001);
  };

  return (
    <section className="lane" aria-label="槳數時間軸">
      <div ref={scroller} className="lane-scroll">
        <div className="lane-track" style={{ minWidth: width }}
          onPointerDown={event => {
            // 觸控保留原生捲動，點一下由各格的 click 處理
            if (event.button !== 0 || event.pointerType === 'touch') return;
            drag.current = { x: event.clientX, moved: false };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={event => {
            const start = drag.current;
            if (!start || (!start.moved && Math.abs(event.clientX - start.x) < 4)) return;
            if (!start.moved) onHold();
            start.moved = true;
            onSeek(timeAt(event));
          }}
          onPointerUp={event => {
            if (drag.current && !drag.current.moved) {
              jump(timeAt(event));
            }
            drag.current = null;
          }}
          onPointerCancel={() => { drag.current = null; }}>
          {strokes.map((stroke, index) => {
            const label = `第 ${index + 1} 槳，拉槳 ${(stroke.drive / 1000).toFixed(2)} 秒，回槳 ${(stroke.recovery / 1000).toFixed(2)} 秒`;
            return (
              <button key={stroke.start} type="button" tabIndex={-1} aria-label={label} title={label}
                className={`lane-stroke${index === current ? ' is-current' : ''}`}
                style={{ left: percent(stroke.start), width: percent(stroke.end - stroke.start) }}
                onClick={event => {
                  const box = event.currentTarget.getBoundingClientRect();
                  const ratio = event.detail ? (event.clientX - box.left) / box.width : 0;
                  jump(stroke.start + Math.max(0, Math.min(0.999, ratio)) * (stroke.end - stroke.start));
                }}>
                <span className="lane-drive" style={{ width: `${stroke.drive / (stroke.end - stroke.start) / 10}%` }} />
                <span className="lane-number">{index + 1}</span>
              </button>
            );
          })}
          {!strokes.length && events.map(event => (
            <span key={`${event.type}-${event.time}`} className={`lane-event is-${event.type}`} style={{ left: percent(event.time) }} />
          ))}
          <span className="lane-head" style={{ left: percent(time) }} />
        </div>
      </div>
      <div className="lane-foot">
        {strokes.length ? <>
          <span><i className="is-drive" />拉槳</span><span><i />回槳</span>
          <span>{current < 0 ? `共 ${strokes.length} 槳` : `第 ${current + 1}／${strokes.length} 槳`}</span>
        </> : <>
          <span>{emptyMessage}</span>
          <button type="button" className="link" onClick={onFix}>調整水平線</button>
        </>}
      </div>
    </section>
  );
}
