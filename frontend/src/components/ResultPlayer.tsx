import { useState } from 'react';
import { createPortal } from 'react-dom';
import { ResultFeedback } from './ResultFeedback';

type Props = {
  src: string;
  jobId: string;
  controlsTarget: HTMLDivElement | null;
  trailFrames: number | null;
  canRedraw: boolean;
  redrawStatus?: 'queued' | 'processing' | 'failed' | null;
  statusError: string;
  onRedraw: (scale: number) => Promise<void>;
};

export function ResultPlayer({ src, jobId, controlsTarget, trailFrames, canRedraw, redrawStatus, statusError, onRedraw }: Props) {
  const [line, setLine] = useState(50);
  const [lineVisible, setLineVisible] = useState(false);
  const [scale, setScale] = useState(trailFrames ?? 25);
  const [submitting, setSubmitting] = useState(false);
  const [redrawError, setRedrawError] = useState('');
  const pending = submitting || redrawStatus === 'queued' || redrawStatus === 'processing';

  return (
    <div className="result-player">
      {controlsTarget && createPortal(
        <>
          <section className="result-player-controls" aria-label="軌跡設定">
            <h3>軌跡設定</h3>
            {canRedraw && (
              <form className="shadow-scale" onSubmit={async (event) => {
                event.preventDefault();
                if (pending || scale === trailFrames) return;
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
                <label>槳影持續時間
                  <input type="range" min="1" max="75" value={scale} disabled={pending} onChange={(event) => setScale(Number(event.currentTarget.value))} />
                </label>
                <span>{scale} 幀</span>
                <button className="button button-outline" type="submit" disabled={pending || scale === trailFrames}>套用</button>
                <span role="status">{redrawError || statusError || (pending ? '正在更新槳影…' : redrawStatus === 'failed' ? '更新失敗，仍顯示上次的結果。' : '')}</span>
              </form>
            )}
            <label><input type="checkbox" checked={lineVisible} onChange={(event) => setLineVisible(event.currentTarget.checked)} /> 顯示入水水平參考線</label>
            {lineVisible && (
              <label className="line-position">水平線高度
                <input type="range" min="0" max="100" value={100 - line} onChange={(event) => setLine(100 - Number(event.currentTarget.value))} />
              </label>
            )}
          </section>
          <ResultFeedback jobId={jobId} />
        </>, controlsTarget,
      )}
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
    </div>
  );
}
