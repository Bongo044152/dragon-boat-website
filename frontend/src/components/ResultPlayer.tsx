import { useState } from 'react';
import { ResultFeedback } from './ResultFeedback';

type Props = {
  src: string;
  jobId: string;
  shadowScale: number;
  canRedraw: boolean;
  redrawStatus?: 'queued' | 'processing' | 'failed' | null;
  statusError: string;
  onRedraw: (scale: number) => Promise<void>;
};

export function ResultPlayer({ src, jobId, shadowScale, canRedraw, redrawStatus, statusError, onRedraw }: Props) {
  const [line, setLine] = useState(50);
  const [lineVisible, setLineVisible] = useState(false);
  const [scale, setScale] = useState(shadowScale);
  const [submitting, setSubmitting] = useState(false);
  const [redrawError, setRedrawError] = useState('');
  const pending = submitting || redrawStatus === 'queued' || redrawStatus === 'processing';

  return (
    <div className="result-player">
      <div className="result-player-controls">
        {canRedraw && (
          <form className="shadow-scale" onSubmit={async (event) => {
            event.preventDefault();
            if (pending || scale === shadowScale) return;
            setSubmitting(true);
            setRedrawError('');
            try {
              await onRedraw(scale);
            } catch (error) {
              setRedrawError(error instanceof Error ? error.message : '無法調整槳影。');
            } finally {
              setSubmitting(false);
            }
          }}>
            <label>槳影線段長度
              <input type="range" min="50" max="150" value={scale} disabled={pending} onChange={(event) => setScale(Number(event.currentTarget.value))} />
            </label>
            <span>{scale}%</span>
            <button className="button button-outline" type="submit" disabled={pending || scale === shadowScale}>套用</button>
            <span role="status">{redrawError || statusError || (pending ? '正在更新槳影…' : redrawStatus === 'failed' ? '更新失敗，仍顯示上次的結果。' : '')}</span>
          </form>
        )}
        <label><input type="checkbox" checked={lineVisible} onChange={(event) => setLineVisible(event.currentTarget.checked)} /> 顯示入水水平參考線</label>
        {lineVisible && (
          <label className="line-position">水平線高度
            <input type="range" min="0" max="100" value={100 - line} onChange={(event) => setLine(100 - Number(event.currentTarget.value))} />
          </label>
        )}
      </div>
      <div className="result-video-frame">
        <video className="video-preview" aria-label="船槳軌跡影片" controls playsInline preload="metadata" src={src} />
        {lineVisible && (
          <div className="waterline" style={{ top: `${line}%` }} aria-hidden="true">
            <span className="waterline-handle"
              onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
              onPointerMove={(event) => {
                if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
                const frame = event.currentTarget.closest('.result-video-frame')?.getBoundingClientRect();
                if (frame?.height) setLine(Math.round(Math.min(100, Math.max(0, (event.clientY - frame.top) / frame.height * 100))));
              }}
            >↕</span>
          </div>
        )}
      </div>
      <ResultFeedback jobId={jobId} />
    </div>
  );
}
