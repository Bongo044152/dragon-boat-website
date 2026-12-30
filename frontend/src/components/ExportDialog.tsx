import { Help, PlayIcon } from './controls';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { TimeRange } from './exportWorker';
import { onBackdrop } from './backdrop';
import { drawTrack, drawWidgets, type Scene } from './overlay';
import { TrimBar } from './TrimBar';

type Props = {
  file: File; scene: Scene; duration: number;
  onClose: () => void;
  actions: (range: TimeRange | undefined) => ReactNode;
  files: ReactNode;
};

// 匯出前的預覽：和匯出用同一套繪圖。這裡只能改匯出的時間範圍
export function ExportDialog({ file, scene, duration, onClose, actions, files }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [range, setRange] = useState<TimeRange>({ start: 0, end: duration });
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [url, setUrl] = useState('');
  const titleId = useId();

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => { if (element?.open) element.close(); };
  }, []);

  useEffect(() => {
    const player = video.current;
    if (!player) return;
    const url = URL.createObjectURL(file);
    player.src = url;
    setUrl(url);
    return () => { player.removeAttribute('src'); player.load(); URL.revokeObjectURL(url); };
  }, [file]);

  useEffect(() => {
    let animation = 0;
    const tick = () => {
      animation = requestAnimationFrame(tick);
      const player = video.current;
      const layer = canvas.current;
      const ctx = layer?.getContext('2d');
      if (!player || !layer || !ctx || player.readyState < 2) return;
      const width = Math.min(1280, player.videoWidth);
      const height = Math.round(width * player.videoHeight / player.videoWidth);
      if (layer.width !== width || layer.height !== height) { layer.width = width; layer.height = height; }
      if (!player.paused && player.currentTime >= range.end) player.currentTime = range.start;
      ctx.drawImage(player, 0, 0, width, height);
      drawTrack(ctx, scene, player.currentTime, width, height);
      drawWidgets(ctx, scene, player.currentTime, width, height);
      setTime(player.currentTime);
    };
    animation = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animation);
  }, [scene, range]);

  function toggle() {
    const player = video.current;
    if (!player) return;
    if (!player.paused) { player.pause(); return; }
    if (player.currentTime < range.start || player.currentTime >= range.end) player.currentTime = range.start;
    void player.play();
  }

  // 左右鍵和滾輪移動預覽進度，只動這裡的影片
  function step(seconds: number) {
    const player = video.current;
    if (!player) return;
    player.pause();
    player.currentTime = Math.max(0, Math.min(duration, player.currentTime + seconds));
  }
  const { frames } = scene.result;
  const frameTime = frames.length > 1 ? (frames[frames.length - 1][0] - frames[0][0]) / (frames.length - 1) : 1 / 30;

  // 滾輪要能擋掉視窗本身的捲動，只能用非 passive 的原生事件
  const preview = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = preview.current;
    if (!element) return;
    let travelled = 0;
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey) return;
      event.preventDefault();
      travelled += (event.deltaY || event.deltaX) * (event.deltaMode === 1 ? 33 : 1);
      // 滑鼠一格約 100；觸控板的小位移累積起來才走一步
      const notches = Math.trunc(travelled / 50);
      if (!notches) return;
      travelled = 0;
      step(Math.sign(notches) * (event.shiftKey ? 1 : 0.2));
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, [duration]);

  const whole = range.start <= 0.05 && range.end >= duration - 0.05;
  return (
    <dialog ref={dialog} className="app-dialog export-dialog" aria-labelledby={titleId}
      {...onBackdrop(onClose)}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onKeyDown={event => {
        // 裁剪把手和輸入欄有自己的方向鍵
        if ((event.target as Element).closest('input, select, textarea, [role=slider]')) return;
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        step((event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 1 : frameTime));
      }}>
      <header className="export-head">
        <h2 id={titleId}>匯出</h2>
        <button type="button" className="button button-outline" onClick={onClose}>關閉</button>
      </header>
      <video ref={video} className="export-source" muted playsInline preload="auto" aria-hidden="true" tabIndex={-1}
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
      <div className="export-body">
        <div className="export-main">
          <div ref={preview} className="preview-click" onClick={toggle}>
            <canvas ref={canvas} className="export-preview" role="img" aria-label="匯出預覽" />
            {!playing && <span className="preview-badge"><PlayIcon playing={false} /></span>}
          </div>
          <div className="trim-row">
            <button type="button" className="button button-outline" aria-label={playing ? '暫停' : '播放'} onClick={toggle}>
              <PlayIcon playing={playing} />
            </button>
            <TrimBar src={url} duration={duration} start={range.start} end={range.end} time={time} showLength
              onTrim={(start, end) => setRange({ start, end })}
              onSeek={next => { if (video.current) video.current.currentTime = next; }} />
          </div>
        </div>
        <div className="export-side">
          <section>
            <h3>影片<Help label="匯出">畫面和預覽相同，要改內容請回到「編輯畫面」。左右鍵逐格（Shift 一秒），在畫面上滾動滑鼠可前後移動。</Help></h3>
            {actions(whole ? undefined : range)}
          </section>
          <section>
            <h3>數據</h3>
            {files}
          </section>
        </div>
      </div>
    </dialog>
  );
}
