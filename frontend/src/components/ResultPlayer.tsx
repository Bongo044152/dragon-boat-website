import type { CSSProperties, PointerEvent, ReactNode } from 'react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { PhaseTimeline } from './PhaseTimeline';
import { SectionHelp } from './SectionHelp';
import { StrokeStats } from './StrokeStats';
import { estimatePaddleTip, paddlePhases, paddleAngle } from './paddlePhases';
import { drawTrail } from './drawTrail';
import { trackResult } from './trackResult';
import type { ExportMessage } from './exportWorker';
import { openCloud, paddleCsv, useTicket, type CloudWindow } from './cloud';
import { onBackdrop } from './backdrop';

export type Frame = [number] | [number, number, number, number, number];
// frames 是平滑後座標，raw_frames 是模型原始輸出；filled 記錄哪些幀是補上的
export type PaddleResult = { width: number; height: number; frames: Frame[]; raw_frames?: Frame[]; filled?: Set<number> };

const defaultView = { scale: 1, x: 0.5, y: 0.5 };
const playbackRates = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];

function constrainView(scale: number, x: number, y: number) {
  const edge = 0.5 / scale;
  const clamp = (point: number) => Math.min(1 - edge, Math.max(edge, point));
  return { scale, x: clamp(x), y: clamp(y) };
}

function zoomAt(view: typeof defaultView, scale: number, x: number, y: number) {
  const nextScale = Math.min(3, Math.max(1, scale));
  const shift = 1 / view.scale - 1 / nextScale;
  return constrainView(nextScale, view.x + (x - 0.5) * shift, view.y + (y - 0.5) * shift);
}

type Props = {
  file: File;
  result: PaddleResult;
  feedback?: ReactNode;
  videoSaved: boolean;
  onVideoSaved: () => void;
  pendingPick: (() => void) | null;
  onDismissReminder: () => void;
};

export function ResultPlayer({ file, result: source, feedback, videoSaved, onVideoSaved, pendingPick, onDismissReminder }: Props) {
  const ticket = useTicket();
  const video = useRef<HTMLVideoElement>(null);
  const angleOverlay = useRef<HTMLDivElement>(null);
  const selectingAngle = useRef(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const videoFrame = useRef<HTMLDivElement>(null);
  const overview = useRef<HTMLCanvasElement>(null);
  const [view, setView] = useState(defaultView);
  const zoomed = view.scale > 1;
  const pan = useRef<{ pointer: number; x: number; y: number; centerX: number; centerY: number; moved: boolean } | null>(null);
  const mapDrag = useRef<{ x: number; y: number } | null>(null);
  const suppressVideoClick = useRef(false);
  const waterlineArea = useRef<HTMLDivElement>(null);
  const lineDrag = useRef<{ y: number; height: number } | null>(null);
  const [line, setLine] = useState(75);
  const [lineVisible, setLineVisible] = useState(true);
  const [smoothing, setSmoothing] = useState(true);
  const result = useMemo(() => trackResult(source, smoothing), [source, smoothing]);
  const [frames, setFrames] = useState(25);
  const [draftFrames, setDraftFrames] = useState('25');
  const [error, setError] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const fullscreenButton = useRef<HTMLButtonElement>(null);
  const speedMenu = useRef<HTMLDetailsElement>(null);
  const exporter = useRef<Worker | null>(null);
  const [exportPercent, setExportPercent] = useState<number | null>(null);
  const [exportError, setExportError] = useState(false);
  const reminder = useRef<HTMLDialogElement>(null);
  const reminderTitle = useId();
  const reminderDetails = useId();
  const framesId = useId();
  const bladeId = useId();
  const frameStepper = useRef<HTMLDivElement>(null);
  const wheelStrip = useRef<HTMLDivElement>(null);
  const wheelMotion = useRef<Animation | null>(null);
  const frameSwipe = useRef<{ y: number; frames: number } | null>(null);
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(100);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [nativeFullscreen, setNativeFullscreen] = useState(false);
  const [viewportFullscreen, setViewportFullscreen] = useState(false);
  const fullscreen = nativeFullscreen || viewportFullscreen;
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [blade, setBlade] = useState(20);
  const [bladeDraft, setBladeDraft] = useState<string | null>(null);
  const phases = useMemo(() => lineVisible ? paddlePhases(result, line, blade) : null, [result, line, lineVisible, blade]);

  function commitBladeRatio() {
    if (bladeDraft && /^\d+$/.test(bladeDraft)) {
      setBlade(Math.max(1, Math.min(99, Number(bladeDraft))));
    }
    setBladeDraft(null);
  }

  useEffect(() => {
    function dismissSpeedMenu(event: globalThis.PointerEvent) {
      const menu = speedMenu.current;
      if (menu?.open && event.target instanceof Node && !menu.contains(event.target)) menu.open = false;
    }
    document.addEventListener('pointerdown', dismissSpeedMenu);
    return () => document.removeEventListener('pointerdown', dismissSpeedMenu);
  }, []);

  useEffect(() => {
    const frame = videoFrame.current;
    if (!frame || !duration) return;
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
      const box = frame.getBoundingClientRect();
      if (!box.width || !box.height) return;
      event.preventDefault();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? box.height : 1);
      const x = (event.clientX - box.left) / box.width;
      const y = (event.clientY - box.top) / box.height;
      setView(current => zoomAt(current, current.scale * Math.exp(-delta / 500), x, y));
    };
    frame.addEventListener('wheel', wheel, { passive: false });
    return () => frame.removeEventListener('wheel', wheel);
  }, [duration]);

  function panVideo(event: PointerEvent<HTMLVideoElement>) {
    const drag = pan.current;
    const frame = videoFrame.current;
    if (!drag || event.pointerId !== drag.pointer || !frame?.clientWidth || !frame.clientHeight) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    drag.moved = true;
    suppressVideoClick.current = true;
    setView(current => constrainView(current.scale,
      drag.centerX - dx / (frame.clientWidth * current.scale),
      drag.centerY - dy / (frame.clientHeight * current.scale)));
  }

  const cloud = useRef<CloudWindow | null>(null);
  const [saving, setSaving] = useState(false);
  const [cloudNote, setCloudNote] = useState('');

  useEffect(() => () => { exporter.current?.terminate(); cloud.current?.close(); }, []);
  const showReminder = pendingPick !== null;
  useEffect(() => {
    const dialog = reminder.current;
    if (showReminder && dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); };
  }, [showReminder]);

  const baseName = file.name.replace(/\.(mp4|mov)$/i, '');
  const videoName = `${baseName}_槳影.mp4`;
  const csvName = `${baseName}_槳座標.csv`;

  function stopExport() {
    exporter.current?.terminate();
    exporter.current = null;
    setExportPercent(null);
  }

  function saveLocal(blob: Blob, name: string) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  }

  function exportVideo(done: (video: Blob) => void, failed?: () => void) {
    if (exporter.current) return;
    const worker = new Worker(new URL('./exportWorker.ts', import.meta.url), { type: 'module' });
    exporter.current = worker;
    setExportError(false);
    setExportPercent(0);
    const fail = () => {
      stopExport();
      setExportError(true);
      failed?.();
    };
    worker.onerror = fail;
    worker.onmessage = ({ data }: MessageEvent<ExportMessage>) => {
      if ('percent' in data) {
        setExportPercent(data.percent);
      } else if ('video' in data) {
        stopExport();
        done(data.video);
      } else {
        fail();
      }
    };
    worker.postMessage({ file, result, frames });
  }

  function downloadVideo() {
    exportVideo(video => {
      saveLocal(video, videoName);
      onVideoSaved();
    });
  }

  function endCloudSave(note = '') {
    cloud.current?.close();
    cloud.current = null;
    stopExport();
    setSaving(false);
    setCloudNote(note);
  }

  // 小視窗要在 click 當下開；檔案備妥且收到 dc:ready 之後才送出
  function saveToCloud(name: string, prepare: (done: (blob: Blob) => void) => void) {
    let ready = false;
    let blob: Blob | null = null;
    const send = () => {
      if (ready && blob) cloud.current?.send({ type: 'dc:save', v: 1, files: [{ name, blob }] });
    };
    const win = openCloud('/site/save', (message) => {
      if (message.type === 'dc:ready') {
        ready = true;
        send();
      } else if (message.type === 'dc:saved') {
        if (name === videoName) onVideoSaved();
        endCloudSave(`已存到雲端：${String(message.folder)}`);
      }
    }, () => endCloudSave());
    if (!win) {
      setCloudNote('瀏覽器擋下了雲端視窗，請允許本站的彈出視窗後再試一次。');
      return;
    }
    cloud.current = win;
    setSaving(true);
    setCloudNote('');
    setExportError(false);
    prepare((done) => {
      blob = done;
      send();
    });
  }

  function updateFrames(value: number) {
    const next = Math.max(1, Math.min(75, Math.round(value)));
    setFrames(next);
    setDraftFrames(String(next));
  }

  function animateWheel(direction: number) {
    if (!direction || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    wheelMotion.current?.cancel();
    wheelMotion.current = wheelStrip.current?.animate(
      [{ transform: `translateY(${direction * 22}px)` }, { transform: 'translateY(0)' }],
      { duration: 170, easing: 'cubic-bezier(.2,.7,.3,1)' },
    ) ?? null;
  }

  useEffect(() => {
    const control = frameStepper.current;
    if (!control) return;
    let total = 0;
    let lastScroll = 0;
    const scroll = (event: WheelEvent) => {
      if (!event.deltaY || event.ctrlKey || event.metaKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      event.preventDefault();
      if (event.timeStamp - lastScroll > 180) total = 0;
      lastScroll = event.timeStamp;
      total += event.deltaY * (event.deltaMode ? 32 : 1);
      if (Math.abs(total) < 28) return;
      const step = total < 0 ? -1 : 1;
      total = 0;
      const next = Math.max(1, Math.min(75, frames + step));
      animateWheel(next - frames);
      setFrames(next);
      setDraftFrames(String(next));
    };
    control.addEventListener('wheel', scroll, { passive: false });
    return () => control.removeEventListener('wheel', scroll);
  }, [frames]);

  useEffect(() => {
    const sync = () => setNativeFullscreen(document.fullscreenElement === stage.current);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  useEffect(() => {
    const playerStage = stage.current;
    if (!viewportFullscreen || !playerStage) return;
    const background: HTMLElement[] = [];
    for (let element: HTMLElement = playerStage; element.parentElement && element !== document.body; element = element.parentElement) {
      for (const sibling of element.parentElement.children) {
        if (!(sibling instanceof HTMLElement) || sibling === element || sibling.inert) continue;
        sibling.inert = true;
        background.push(sibling);
      }
    }
    document.documentElement.classList.add('player-fullscreen-open');
    fullscreenButton.current?.focus({ preventScroll: true });
    return () => {
      for (const element of background) element.inert = false;
      document.documentElement.classList.remove('player-fullscreen-open');
    };
  }, [viewportFullscreen]);

  async function toggleFullscreen() {
    if (viewportFullscreen) {
      setViewportFullscreen(false);
      return;
    }
    const playerStage = stage.current;
    if (!playerStage) return;
    if (document.fullscreenElement === playerStage) {
      await document.exitFullscreen();
      return;
    }
    if (document.fullscreenEnabled && playerStage.requestFullscreen) {
      try {
        await playerStage.requestFullscreen();
        return;
      } catch {
        // Some browsers expose the API but reject fullscreen for a player container.
      }
    }
    setViewportFullscreen(true);
  }

  useEffect(() => {
    if (!playing) return;
    let animation = 0;
    let last = 0;
    const tick = (now: number) => {
      const player = video.current;
      if (!player || player.paused || player.ended) return;
      if (now - last >= 30 && !player.seeking) {
        setTime(player.currentTime);
        last = now;
      }
      animation = requestAnimationFrame(tick);
    };
    animation = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animation);
  }, [playing]);

  // 按住拖動時影片停住；放開後，原本在播放就接著播。
  function holdPlayback() {
    const player = video.current;
    if (!player || player.paused) return;
    player.pause();
    const release = () => {
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      if (!player.ended) void player.play();
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
  }

  function seek(position: number) {
    const player = video.current;
    if (!player || !duration || !Number.isFinite(position)) return;
    const target = Math.max(0, Math.min(duration, position));
    player.currentTime = target;
    setTime(target);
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
    const angle = angleOverlay.current;
    const updateAngle = (value: string) => {
      if (!angle || angle.textContent === value || selectingAngle.current) return;
      const selection = document.getSelection();
      if (selection && !selection.isCollapsed
        && (angle.contains(selection.anchorNode) || angle.contains(selection.focusNode))) return;
      angle.textContent = value;
    };

    const draw = (time: number) => {
      if (!layer.clientWidth || !layer.clientHeight || !player.videoWidth || !player.videoHeight) return;
      const ratio = Math.min(window.devicePixelRatio, 2);
      const width = Math.round(layer.clientWidth * ratio);
      const height = Math.round(layer.clientHeight * ratio);
      if (layer.width !== width || layer.height !== height) {
        layer.width = width;
        layer.height = height;
      }
      ctx.clearRect(0, 0, width, height);
      const fit = Math.min(width / player.videoWidth, height / player.videoHeight);
      const displayedWidth = player.videoWidth * fit;
      const displayedHeight = player.videoHeight * fit;
      const reference = waterlineArea.current;
      if (reference) {
        reference.style.insetInline = `${(width - displayedWidth) / width * 50}%`;
        reference.style.insetBlock = `${(height - displayedHeight) / height * 50}%`;
        reference.style.setProperty('--video-height-ratio', String(displayedHeight / height));
      }
      const map = overview.current;
      if (map && player.readyState >= 2) {
        const thumbnailHeight = Math.max(1, Math.round(map.width * height / width));
        if (map.height !== thumbnailHeight) map.height = thumbnailHeight;
        const thumbnail = map.getContext('2d');
        thumbnail?.clearRect(0, 0, map.width, map.height);
        thumbnail?.drawImage(player, (width - displayedWidth) / width * map.width / 2,
          (height - displayedHeight) / height * map.height / 2,
          displayedWidth / width * map.width, displayedHeight / height * map.height);
      }
      const x = (point: number) => (width - displayedWidth) / 2 + point * displayedWidth / result.width;
      const y = (point: number) => (height - displayedHeight) / 2 + point * displayedHeight / result.height;
      const row = drawTrail(ctx, result, time, frames, x, y, ratio);
      if (!row || (row[1] === row[3] && row[2] === row[4])) {
        updateAngle('目前未追蹤到槳');
        return;
      }
      const angle = paddleAngle(row[3] - row[1], row[4] - row[2]);
      let label = `槳角 ${angle.toFixed(1)}°`;
      if (phases) {
        const root = row[4];
        const tip = estimatePaddleTip(row, blade);
        const level = result.height * line / 100;
        const state = Math.min(root, tip.y) > level ? '完全沒入'
          : Math.max(root, tip.y) < level ? '完全離水' : '部分沒入';
        label += ` · ${state}`;
        const bladePath = new Path2D();
        bladePath.moveTo(x(row[3]), y(root));
        bladePath.lineTo(x(tip.x), y(tip.y));
        const waterY = y(level);
        ctx.save();
        ctx.lineWidth = 5 * ratio;
        ctx.lineCap = 'butt';
        ctx.strokeStyle = '#ffb45c';
        ctx.stroke(bladePath);
        ctx.beginPath();
        ctx.rect(0, waterY, width, height - waterY);
        ctx.clip();
        ctx.strokeStyle = '#36e0db';
        ctx.stroke(bladePath);
        ctx.restore();

        ctx.fillStyle = '#8fffe1';
        ctx.beginPath();
        ctx.arc(x(tip.x), y(tip.y), 5 * ratio, 0, Math.PI * 2);
        ctx.fill();

        let index = phases.events.length - 1;
        while (index >= 0 && phases.events[index].time > time + 0.0001) index--;
        const recent = phases.events[index];
        if (recent && time - recent.time < 0.7) {
          label += `
${recent.type === 'entry' ? '入水' : '出水'} ${recent.angle.toFixed(1)}°`;
        }
      }
      updateAngle(label);
    };

    const redraw = () => draw(player.currentTime);
    const finishSelection = () => {
      if (!selectingAngle.current) return;
      selectingAngle.current = false;
      redraw();
    };
    const refreshReadout = () => {
      if (player.paused) redraw();
    };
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
    window.addEventListener('pointerup', finishSelection);
    window.addEventListener('pointercancel', finishSelection);
    document.addEventListener('selectionchange', refreshReadout);
    redraw();
    return () => {
      if (usesVideoFrames) player.cancelVideoFrameCallback(callback);
      else player.removeEventListener('timeupdate', redraw);
      observer.disconnect();
      player.removeEventListener('loadeddata', redraw);
      player.removeEventListener('seeked', redraw);
      window.removeEventListener('pointerup', finishSelection);
      window.removeEventListener('pointercancel', finishSelection);
      document.removeEventListener('selectionchange', refreshReadout);
    };
  }, [frames, result, phases, line, blade, zoomed]);

  const events = phases?.events ?? [];
  let entryIndex = -1;
  for (let index = 0; index < events.length && events[index].time <= time + 0.0001; index++) {
    if (events[index].type === 'entry') entryIndex = index;
  }
  const entry = events[entryIndex];
  const next = events[entryIndex + 1];
  const exit = entry && next?.type === 'exit' && next.time <= time + 0.0001 && next.start?.time === entry.time ? next : undefined;
  const recovery = entry?.start?.type === 'exit' ? entry.time - entry.start.time : undefined;
  const shiftX = (0.5 - view.x) * view.scale * 100;
  const shiftY = (0.5 - view.y) * view.scale * 100;
  const waterlineTop = `calc(${50 + (line - 50) * view.scale}% + ${shiftY}% / var(--video-height-ratio, 1))`;
  const overviewSize = 100 / view.scale;

  return (
    <section className="result-player" aria-label="分析結果">
      {error && <p className="error" role="alert">瀏覽器無法播放這支影片，請改用可播放的 H.264 MP4。</p>}
      <div className="result-media">
      <div ref={stage} className={`result-stage${viewportFullscreen ? ' is-viewport-fullscreen' : ''}`}
        role={viewportFullscreen ? 'dialog' : undefined}
        aria-modal={viewportFullscreen || undefined}
        aria-label={viewportFullscreen ? '全螢幕影片播放器' : undefined}
        onKeyDown={event => {
          if (viewportFullscreen && event.key === 'Escape' && !event.defaultPrevented) {
            setViewportFullscreen(false);
            fullscreenButton.current?.focus({ preventScroll: true });
          }
        }}>
      <div className="result-projection">
      <div ref={videoFrame} className={`result-video-frame${zoomed ? ' is-zoomed' : ''}`}>
        <div className="result-image" style={zoomed ? { transform: `translate(${shiftX}%, ${shiftY}%) scale(${view.scale})` } : undefined}>
        <video ref={video} className="video-preview" aria-label="船槳軌跡影片" playsInline preload="metadata" onError={() => setError(true)}
          onPointerDown={event => {
            if (event.button !== 0 || !event.isPrimary) return;
            suppressVideoClick.current = false;
            if (!zoomed) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            pan.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, centerX: view.x, centerY: view.y, moved: false };
          }}
          onPointerMove={panVideo}
          onLostPointerCapture={event => { if (pan.current?.pointer === event.pointerId) pan.current = null; }}
          onClick={() => {
            if (suppressVideoClick.current) return;
            void (video.current?.paused ? video.current.play() : video.current?.pause());
          }}
          onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
          onRateChange={event => setPlaybackRate(event.currentTarget.playbackRate)}
          onVolumeChange={event => {
            const player = event.currentTarget;
            setVolume(player.muted ? 0 : Math.round(player.volume * 100));
          }}
          onTimeUpdate={(event) => {
            if (!event.currentTarget.seeking) setTime(event.currentTarget.currentTime);
          }}
          onSeeked={(event) => setTime(event.currentTarget.currentTime)}
          onLoadedMetadata={(event) => {
            setDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0);
            stage.current?.style.setProperty('--ar', `${event.currentTarget.videoWidth} / ${event.currentTarget.videoHeight}`);
          }}
          // Firefox：影片開頭有空檔時，第一次播放會卡在 0 秒，載入後先 seek 一次即可。
          onLoadedData={(event) => { event.currentTarget.currentTime = 0; }} />
        <canvas ref={canvas} className="paddle-overlay" aria-hidden="true" />
        </div>
        <div className="angle-overlay" ref={angleOverlay}
          onPointerDown={event => { if (event.button === 0) selectingAngle.current = true; }} />
        {lineVisible && (
          <div ref={waterlineArea} className="waterline-area"
            style={{ '--waterline-top': waterlineTop } as CSSProperties}>
            <div className="waterline" aria-hidden="true" />
            <button type="button" className="waterline-handle"
              aria-label={`調整入水水平參考線，目前高度 ${Math.round(100 - line)}%`}
              onPointerDown={(event) => {
                lineDrag.current = { y: event.clientY, height: line };
                event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onPointerMove={(event) => {
                const start = lineDrag.current;
                if (!start || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
                const box = waterlineArea.current?.getBoundingClientRect();
                if (box?.height) setLine(Math.max(0, Math.min(100, start.height + (event.clientY - start.y) / (box.height * view.scale) * 100)));
              }}
              onLostPointerCapture={() => { lineDrag.current = null; }}
              onKeyDown={(event) => {
                if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                event.preventDefault();
                const direction = event.key === 'ArrowUp' ? -1 : 1;
                setLine((current) => Math.max(0, Math.min(100, current + direction)));
              }}
            ><span className="waterline-grip" aria-hidden="true"><i /></span></button>
          </div>
        )}
        {zoomed && <div className="result-zoom-overview">
          <button type="button" className="result-zoom-map" aria-label="小地圖，拖曳、點選或用方向鍵移動畫面" title="小地圖"
            onPointerDown={event => {
              if (event.button !== 0 || !event.isPrimary) return;
              const map = event.currentTarget;
              const box = map.getBoundingClientRect();
              const x = (event.clientX - box.left) / box.width;
              const y = (event.clientY - box.top) / box.height;
              const inside = Math.abs(x - view.x) <= 0.5 / view.scale && Math.abs(y - view.y) <= 0.5 / view.scale;
              mapDrag.current = inside ? { x: x - view.x, y: y - view.y } : { x: 0, y: 0 };
              map.setPointerCapture(event.pointerId);
              if (!inside) setView(current => constrainView(current.scale, x, y));
            }}
            onPointerMove={event => {
              const drag = mapDrag.current;
              const map = event.currentTarget;
              if (!drag || !map.hasPointerCapture(event.pointerId)) return;
              const box = map.getBoundingClientRect();
              setView(current => constrainView(current.scale,
                (event.clientX - box.left) / box.width - drag.x,
                (event.clientY - box.top) / box.height - drag.y));
            }}
            onLostPointerCapture={() => { mapDrag.current = null; }}
            onClick={event => {
              if (event.detail === 0) setView(current => constrainView(current.scale, 0.5, 0.5));
            }}
            onKeyDown={event => {
              const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
              const direction = directions[event.key as keyof typeof directions];
              if (!direction) return;
              event.preventDefault();
              setView(current => constrainView(current.scale, current.x + direction[0] * 0.05, current.y + direction[1] * 0.05));
            }}>
            <canvas ref={overview} width={144} height={81} aria-hidden="true" />
            <span aria-hidden="true" style={{ width: `${overviewSize}%`, height: `${overviewSize}%`, left: `${view.x * 100}%`, top: `${view.y * 100}%` }} />
          </button>
        </div>}
      </div>
      </div>
      <div className="result-transport">
        <input className="playback-progress" type="range" aria-label="播放位置" min={0} max={duration || 1} step={0.01} value={time} disabled={!duration}
          onChange={(event) => seek(event.currentTarget.valueAsNumber)}
          onPointerDown={(event) => { if (event.button === 0) holdPlayback(); }}
          onPointerMove={(event) => {
            // 只有停在圓點上才顯示左右拖動游標，其餘位置是一般點選。
            const input = event.currentTarget;
            const { left, width } = input.getBoundingClientRect();
            const thumb = left + 8 + (input.valueAsNumber / Number(input.max)) * (width - 16);
            input.style.cursor = Math.abs(event.clientX - thumb) <= 10 ? 'ew-resize' : 'pointer';
          }} />
        <button type="button" className="button button-outline transport-icon"
          aria-label={playing ? '暫停' : '播放'} title={playing ? '暫停' : '播放'}
          onClick={() => void (playing ? video.current?.pause() : video.current?.play())}>
          <span className={playing ? 'pause-symbol' : 'play-symbol'} aria-hidden="true" />
        </button>
        <div className="volume-control">
          <button type="button" className="button button-outline transport-icon"
            aria-label={volume === 0 ? '取消靜音' : '靜音'} aria-pressed={volume === 0} title={volume === 0 ? '取消靜音' : '靜音'}
            onClick={() => {
              const player = video.current;
              if (!player) return;
              const silent = player.muted || player.volume === 0;
              if (silent && player.volume === 0) player.volume = 1;
              player.muted = !silent;
            }}>
            <svg className="volume-symbol" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 9h4l5-4v14l-5-4H3z" fill="currentColor" />
              <path d={volume === 0 ? 'M16 9l6 6M22 9l-6 6' : 'M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13'} />
            </svg>
          </button>
          <label className="volume-panel">
            <input type="range" min={0} max={100} step={1} value={volume} aria-label="音量" aria-valuetext={`${volume}%`}
              onChange={event => {
                const player = video.current;
                if (!player) return;
                const next = event.currentTarget.valueAsNumber;
                player.volume = next / 100;
                player.muted = next === 0;
                setVolume(player.muted ? 0 : Math.round(player.volume * 100));
              }} />
            <span aria-hidden="true">{volume}%</span>
          </label>
        </div>
        <span className="playback-time">{time.toFixed(1)} / {duration.toFixed(1)} 秒</span>
        <details ref={speedMenu} className="playback-rate" onBlur={event => {
          if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
        }} onKeyDown={event => {
          if (event.key !== 'Escape' || !event.currentTarget.open) return;
          event.preventDefault();
          event.currentTarget.open = false;
          event.currentTarget.querySelector('summary')?.focus({ preventScroll: true });
        }}>
          <summary aria-label={`播放速度，目前 ${playbackRate} 倍`}>
            <span>{playbackRate}<span className="playback-rate-times">×</span></span>
            <span className="playback-rate-chevron" aria-hidden="true" />
          </summary>
          <div className="playback-rate-options" role="group" aria-label="播放速度選項">
            {playbackRates.map(rate => (
              <button key={rate} type="button" aria-pressed={rate === playbackRate} onClick={() => {
                if (video.current) video.current.playbackRate = rate;
                const menu = speedMenu.current;
                if (menu) {
                  menu.open = false;
                  menu.querySelector('summary')?.focus({ preventScroll: true });
                }
              }}>{rate}×</button>
            ))}
          </div>
        </details>
          <button ref={fullscreenButton} type="button" className="button button-outline transport-icon"
            aria-label={fullscreen ? '離開全螢幕' : '全螢幕'} title={fullscreen ? '離開全螢幕' : '全螢幕'}
            onClick={() => void toggleFullscreen()}>
            <span className={fullscreen ? 'fullscreen-symbol is-exit' : 'fullscreen-symbol'} aria-hidden="true" />
          </button>
      </div>
      </div>
      {phases && <PhaseTimeline events={phases.events}
        emptyMessage={phases.tipCrossed ? '槳尖曾穿越水平線，但未記錄到完整入水或出水。請確認藍點（槳根）與綠點（估算槳尖）的位置。'
          : phases.interrupted ? '追蹤中途斷掉，沒有偵測到完整的入水或出水。'
          : '目前未偵測到完整入水或出水。請確認水平線與槳葉比例。'} duration={duration} time={time} onSeek={seek} onHold={holdPlayback} />}
      {lineVisible && <StrokeStats result={result} line={line} blade={blade} onSeek={seek}
        onDownload={csv => saveLocal(csv, `${baseName}_每槳數據.csv`)} />}
      </div>
      <aside className="result-tools" aria-label="結果操作、單槳數據與分析設定">
        <section className="result-metrics">
          <SectionHelp title="本槳數據">
            <p>入水與出水角度是槳和水平線的夾角，水平為 0°，垂直為 90°。</p>
            <p>水中時間從入水算到出水，回槳時間從出水算到下一次入水。</p>
            <p>「—」表示目前沒有對應數據。</p>
          </SectionHelp>
          <dl>
            <div><dt>入水角度</dt><dd>{entry ? `${entry.angle.toFixed(1)}°` : '—'}</dd></div>
            <div><dt>出水角度</dt><dd>{exit ? `${exit.angle.toFixed(1)}°` : '—'}</dd></div>
            <div><dt>水中時間</dt><dd>{entry && exit ? `${(exit.time - entry.time).toFixed(2)} 秒` : '—'}</dd></div>
            <div><dt>回槳時間</dt><dd>{recovery === undefined ? '—' : `${recovery.toFixed(2)} 秒`}</dd></div>
          </dl>
        </section>
        <section className="result-options">
          <SectionHelp title="分析設定">
            <p>拖曳水平參考線對準水面，再依實際槳具調整槳葉比例。</p>
            <p>橘色線段顯示在水面上的估算槳葉。</p>
            <p>平滑可減少槳影抖動，適合慢動作影片。影片不是慢動作時建議關閉，否則快速揮槳的位置會偏掉。</p>
            <p>槳影持續時間以幀計，可滾動或直接輸入數字，幀數越大，保留的軌跡越長。</p>
          </SectionHelp>
      <div className="result-player-controls">
      <label className="waterline-toggle">
        <span>顯示入水水平參考線</span>
        <input type="checkbox" checked={lineVisible} onChange={(event) => setLineVisible(event.currentTarget.checked)} />
      </label>
      <label className="waterline-toggle">
        <span>平滑槳的軌跡</span>
        <input type="checkbox" checked={smoothing} onChange={(event) => setSmoothing(event.currentTarget.checked)} />
      </label>
      <div className="blade-ratio">
        <label htmlFor={bladeId}>槳葉占整支槳的比例</label>
        <input id={bladeId} type="range" min="1" max="99" value={blade} disabled={!lineVisible} onChange={event => {
          setBlade(event.currentTarget.valueAsNumber);
          setBladeDraft(null);
        }} />
        <label className="blade-value">
          <input type="text" inputMode="numeric" aria-label="輸入槳葉比例（百分比）" value={bladeDraft ?? blade}
            style={{ width: `${Math.max(1, Math.min(3, String(bladeDraft ?? blade).length))}ch` }}
            disabled={!lineVisible} onFocus={event => event.currentTarget.select()} onBlur={commitBladeRatio}
            onChange={event => setBladeDraft(event.currentTarget.value)}
            onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
          <span aria-hidden="true">%</span>
        </label>
      </div>
        <div className="trail-duration">
          <label htmlFor={framesId}>槳影持續時間</label>
          <div className="frame-stepper" ref={frameStepper}
            onPointerDown={event => {
              if (event.button !== 0 || (event.pointerType === 'mouse' && event.target instanceof HTMLInputElement)) return;
              frameSwipe.current = { y: event.clientY, frames };
              if (!(event.target instanceof HTMLInputElement)) event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={event => {
              const start = frameSwipe.current;
              if (!start) return;
              const steps = Math.trunc((start.y - event.clientY) / 22);
              if (steps && !event.currentTarget.hasPointerCapture(event.pointerId)) {
                event.currentTarget.setPointerCapture(event.pointerId);
              }
              const next = Math.max(1, Math.min(75, start.frames + steps));
              if (frames !== next) {
                animateWheel(Math.sign(next - frames));
                updateFrames(next);
              }
            }}
            onPointerUp={() => { frameSwipe.current = null; }}
            onPointerCancel={() => { frameSwipe.current = null; }}
            onLostPointerCapture={event => { if (event.target === event.currentTarget) frameSwipe.current = null; }}>
            <div className="frame-wheel-strip" ref={wheelStrip}>
              <span aria-hidden="true">{frames > 1 ? frames - 1 : ' '}</span>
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
              <span aria-hidden="true">{frames < 75 ? frames + 1 : ' '}</span>
            </div>
          </div>
          <span id={`${framesId}-unit`}>幀</span>
        </div>
      </div>
        </section>
        <div className="result-actions">
          {feedback}
          <div className="result-export">
            {exportPercent === null ? !saving && (
              <>
                <button type="button" className="button button-outline result-download"
                  onClick={downloadVideo}>下載槳影影片</button>
                {ticket && (
                  <>
                    <button type="button" className="button button-outline"
                      onClick={() => saveToCloud(videoName, (done) => exportVideo(done, () => endCloudSave()))}>影片存到雲端</button>
                    <button type="button" className="button button-outline"
                      onClick={() => saveLocal(paddleCsv(result), csvName)}>下載 CSV</button>
                    <button type="button" className="button button-outline"
                      onClick={() => saveToCloud(csvName, (done) => done(paddleCsv(result)))}>CSV 存到雲端</button>
                  </>
                )}
              </>
            ) : (
              <>
                <progress aria-label="影片匯出進度" value={exportPercent} max={100} />
                <span>匯出中 {exportPercent}%</span>
                <button type="button" className="button button-outline" onClick={saving ? () => endCloudSave() : stopExport}>取消匯出</button>
              </>
            )}
            {saving && exportPercent === null && (
              <>
                <span role="status">請在雲端視窗完成儲存…</span>
                <button type="button" className="button button-outline" onClick={() => endCloudSave()}>取消</button>
              </>
            )}
            {cloudNote && <p role="status">{cloudNote}</p>}
            {exportError && <p className="error" role="alert">匯出失敗，請改用新版 Chrome 或 Edge 再試一次。</p>}
          </div>
        </div>
      </aside>
      <dialog ref={reminder} {...onBackdrop(() => onDismissReminder())} className="app-dialog save-reminder" aria-labelledby={reminderTitle} aria-describedby={reminderDetails}
        onCancel={event => { event.preventDefault(); onDismissReminder(); }}>
        <h2 id={reminderTitle}>{videoSaved ? '影片已開始下載' : '要先下載這次的分析影片嗎？'}</h2>
        <p id={reminderDetails}>{videoSaved ? '可以留在這裡查看結果，或繼續離開。' : '離開後，這次的分析結果將無法再開啟。'}</p>
        {exportPercent !== null && <p role="status">正在匯出影片… {exportPercent}%</p>}
        {exportError && !videoSaved && <p className="error" role="alert">匯出失敗。你可以重試或留在這裡查看結果。</p>}
        <div className="save-reminder-actions">
          <button type="button" className="button button-outline" autoFocus onClick={onDismissReminder}>留在此頁</button>
          <button type="button" className={`button ${videoSaved ? 'button-primary' : 'button-outline'}`}
            onClick={() => { reminder.current?.close(); onDismissReminder(); pendingPick?.(); }}>
            {videoSaved ? '繼續離開' : '捨棄並離開'}
          </button>
          {!videoSaved && <button type="button" className="button button-primary"
            disabled={exportPercent !== null || saving} onClick={downloadVideo}>下載槳影影片</button>}
        </div>
      </dialog>
    </section>
  );
}
