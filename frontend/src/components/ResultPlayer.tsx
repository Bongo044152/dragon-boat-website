import { useEffect, useId, useRef, useState } from 'react';
import { drawTrail } from './drawTrail';
import type { ExportMessage } from './exportWorker';

type Frame = [number] | [number, number, number, number, number];
export type PaddleResult = { width: number; height: number; frames: Frame[] };

export function ResultPlayer({ file, result }: { file: File; result: PaddleResult }) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const lineDrag = useRef<{ y: number; height: number } | null>(null);
  const [line, setLine] = useState(50);
  const [lineVisible, setLineVisible] = useState(false);
  const [frames, setFrames] = useState(25);
  const [draftFrames, setDraftFrames] = useState('25');
  const [error, setError] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const exporter = useRef<Worker | null>(null);
  const [exportPercent, setExportPercent] = useState<number | null>(null);
  const [exportError, setExportError] = useState(false);
  const framesId = useId();
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => () => exporter.current?.terminate(), []);

  function stopExport() {
    exporter.current?.terminate();
    exporter.current = null;
    setExportPercent(null);
  }

  function download() {
    const worker = new Worker(new URL('./exportWorker.ts', import.meta.url), { type: 'module' });
    exporter.current = worker;
    setExportError(false);
    setExportPercent(0);
    const fail = () => {
      stopExport();
      setExportError(true);
    };
    worker.onerror = fail;
    worker.onmessage = ({ data }: MessageEvent<ExportMessage>) => {
      if ('percent' in data) {
        setExportPercent(data.percent);
      } else if ('video' in data) {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(data.video);
        link.download = `${file.name.replace(/\.mp4$/i, '')}_槳影.mp4`;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(link.href), 60000);
        stopExport();
      } else {
        fail();
      }
    };
    worker.postMessage({ file, result, frames });
  }

  function updateFrames(value: number) {
    const next = Math.max(1, Math.min(75, Math.round(value)));
    setFrames(next);
    setDraftFrames(String(next));
  }

  useEffect(() => {
    const player = video.current;
    if (!player) return;
    const url = URL.createObjectURL(file);
    player.src = url;
    return () => {
      player.removeAttribute('src');
      player.load();
      URL.revokeObjectURL(url);
    };
  }, [file]);

  useEffect(() => {
    const player = video.current;
    const layer = canvas.current;
    const ctx = layer?.getContext('2d');
    if (!player || !layer || !ctx) return;
    let callback = 0;

    const draw = (time: number) => {
      const size = layer.getBoundingClientRect();
      if (!size.width || !size.height || !player.videoWidth || !player.videoHeight) return;
      const ratio = Math.min(window.devicePixelRatio, 2);
      const width = Math.round(size.width * ratio);
      const height = Math.round(size.height * ratio);
      if (layer.width !== width || layer.height !== height) {
        layer.width = width;
        layer.height = height;
      }
      ctx.clearRect(0, 0, width, height);
      const fit = Math.min(width / player.videoWidth, height / player.videoHeight);
      const displayedWidth = player.videoWidth * fit;
      const displayedHeight = player.videoHeight * fit;
      const x = (point: number) => (width - displayedWidth) / 2 + point * displayedWidth / result.width;
      const y = (point: number) => (height - displayedHeight) / 2 + point * displayedHeight / result.height;
      drawTrail(ctx, result, time, frames, x, y, ratio);
    };

    const redraw = () => draw(player.currentTime);
    const usesVideoFrames = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
    const onFrame: VideoFrameRequestCallback = (_now, metadata) => {
      draw(metadata.mediaTime);
      callback = player.requestVideoFrameCallback(onFrame);
    };
    if (usesVideoFrames) callback = player.requestVideoFrameCallback(onFrame);
    else player.addEventListener('timeupdate', redraw);
    const observer = new ResizeObserver(redraw);
    observer.observe(layer);
    player.addEventListener('loadeddata', redraw);
    player.addEventListener('seeked', redraw);
    redraw();
    return () => {
      if (usesVideoFrames) player.cancelVideoFrameCallback(callback);
      else player.removeEventListener('timeupdate', redraw);
      observer.disconnect();
      player.removeEventListener('loadeddata', redraw);
      player.removeEventListener('seeked', redraw);
    };
  }, [frames, result]);

  return (
    <section className="result-player" aria-label="分析結果">
      {error && <p className="error" role="alert">瀏覽器無法播放這支原片，請改用可播放的 H.264 MP4。</p>}
      <div ref={stage} className="result-stage">
      <div className="result-video-frame">
        <video ref={video} className="video-preview" aria-label="船槳軌跡影片" playsInline preload="metadata" onError={() => setError(true)}
          onClick={() => void (video.current?.paused ? video.current.play() : video.current?.pause())}
          onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
          onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
          onLoadedMetadata={(event) => {
            setDuration(event.currentTarget.duration);
            stage.current?.style.setProperty('--ar', `${event.currentTarget.videoWidth} / ${event.currentTarget.videoHeight}`);
          }} />
        <canvas ref={canvas} className="paddle-overlay" aria-hidden="true" />
        {lineVisible && (
          <>
            <div className="waterline" style={{ top: `${line}%` }} aria-hidden="true" />
            <button type="button" className="waterline-handle"
              aria-label={`調整入水水平參考線，目前高度 ${Math.round(100 - line)}%`}
              style={{ top: `clamp(22px, ${line}%, calc(100% - 60px))` }}
              onPointerDown={(event) => {
                lineDrag.current = { y: event.clientY, height: line };
                event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onPointerMove={(event) => {
                const start = lineDrag.current;
                if (!start || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
                const box = event.currentTarget.closest('.result-video-frame')?.getBoundingClientRect();
                if (box?.height) setLine(Math.max(0, Math.min(100, start.height + (event.clientY - start.y) / box.height * 100)));
              }}
              onLostPointerCapture={() => { lineDrag.current = null; }}
              onKeyDown={(event) => {
                if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                event.preventDefault();
                const direction = event.key === 'ArrowUp' ? -1 : 1;
                setLine((current) => Math.max(0, Math.min(100, current + direction)));
              }}
            ><span aria-hidden="true">↕</span></button>
          </>
        )}
      </div>
      <div className="result-transport">
        <button type="button" className="button button-outline" onClick={() => void (playing ? video.current?.pause() : video.current?.play())}>{playing ? '暫停' : '播放'}</button>
        <input type="range" aria-label="播放位置" min={0} max={duration || 1} step="any" value={time}
          onChange={(event) => { if (video.current) video.current.currentTime = event.currentTarget.valueAsNumber; }} />
        <span>{time.toFixed(1)} / {duration.toFixed(1)} 秒</span>
        {document.fullscreenEnabled && (
          <button type="button" className="button button-outline"
            onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : stage.current?.requestFullscreen())}>全螢幕</button>
        )}
      </div>
      </div>
      <div className="result-player-controls">
        <div className="trail-duration">
          <label htmlFor={framesId}>槳影持續時間</label>
          <div className="frame-stepper">
            <input id={framesId} type="number" inputMode="numeric" min="1" max="75" step="1" value={draftFrames}
              aria-describedby={`${framesId}-unit`}
              onChange={(event) => {
                const field = event.currentTarget;
                setDraftFrames(field.value);
                const value = field.valueAsNumber;
                if (Number.isInteger(value) && value >= 1 && value <= 75) setFrames(value);
              }}
              onBlur={(event) => {
                const value = event.currentTarget.valueAsNumber;
                updateFrames(Number.isFinite(value) ? value : frames);
              }}
            />
            <div className="frame-stepper-buttons">
              <button type="button" aria-label="增加一幀" disabled={frames === 75} onClick={() => updateFrames(frames + 1)}>+</button>
              <button type="button" aria-label="減少一幀" disabled={frames === 1} onClick={() => updateFrames(frames - 1)}>−</button>
            </div>
          </div>
          <span id={`${framesId}-unit`}>幀</span>
        </div>
        <label className="waterline-toggle"><input type="checkbox" checked={lineVisible} onChange={(event) => setLineVisible(event.currentTarget.checked)} /> 顯示入水水平參考線</label>
      </div>
      <div className="result-export">
        {exportPercent === null ? (
          <button type="button" className="button button-outline" onClick={download}>下載槳影影片</button>
        ) : (
          <>
            <progress aria-label="影片匯出進度" value={exportPercent} max={100} />
            <span>匯出中 {exportPercent}%</span>
            <button type="button" className="button button-outline" onClick={stopExport}>取消匯出</button>
          </>
        )}
        {exportError && <p className="error" role="alert">匯出失敗，請改用新版 Chrome 或 Edge 再試一次。</p>}
      </div>
    </section>
  );
}
