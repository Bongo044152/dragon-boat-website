import type { CSSProperties, PointerEvent, ReactNode } from 'react';
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import sstcLogo from '../assets/sstc-logo.png';
import { paddleCsv, useTicket } from './cloud';
import { onBackdrop } from './backdrop';
import { Segmented } from './controls';
import { ExportDialog } from './ExportDialog';
import { Inspector, type Layer, type Settings } from './Inspector';
import { corners, defaultStyle, drawTrack, drawWidgets, moveWidget, offsetRange, showWidget, type Box, type Corner, type Scene, type Widget, type WidgetKind } from './overlay';
import { paddlePhases } from './paddlePhases';
import { clearPreferences, loadPreferences, logoFromData, logoToData, savePreferences } from './preferences';
import { StrokeChart, StrokeTable } from './StrokeStats';
import { initialLine, strokesCsv, strokeStats } from './strokeMetrics';
import { StrokePanel } from './StrokePanel';
import { StrokeTimeline } from './StrokeTimeline';
import { trackResult } from './trackResult';
import { Transport } from './Transport';
import { saveLocal, useExport } from './useExport';

export type Frame = [number] | [number, number, number, number, number];
// frames 是平滑後座標，raw_frames 是模型原始輸出；filled 記錄哪些幀是補上的
export type PaddleResult = { width: number; height: number; frames: Frame[]; raw_frames?: Frame[]; confidence?: number[]; filled?: Set<number>; conflicts?: number };

// 螢幕夠高時，逐槳折線圖放在影片下方
const tall = window.matchMedia('(min-width: 1024px) and (min-height: 760px)');
const defaultSettings: Settings = { line: 75, lineVisible: true, smoothing: false, fill: true, frames: 25, blade: 0, style: defaultStyle };

type Props = {
  file: File;
  result: PaddleResult;
  speed?: number; // 上傳時的快慢倍率，影響後處理
  feedback?: ReactNode;
  videoSaved: boolean;
  onVideoSaved: () => void;
  pendingPick: (() => void) | null;
  onDismissReminder: () => void;
};

export function ResultPlayer({ file, result: source, speed = 1, feedback, videoSaved, onVideoSaved, pendingPick, onDismissReminder }: Props) {
  const ticket = useTicket();
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const widgetCanvas = useRef<HTMLCanvasElement>(null);
  const boxes = useRef<Box[]>([]);
  const widgetDrag = useRef<{ kind: WidgetKind; x: number; y: number; widgets: typeof defaultStyle.widgets; moved: boolean } | null>(null);
  const slots = useRef<(Omit<Box, 'kind'> & { corner: Corner })[]>([]); // 空角落的影子
  const videoFrame = useRef<HTMLDivElement>(null);
  const suppressVideoClick = useRef(false);
  const waterlineArea = useRef<HTMLDivElement>(null);
  const lineDrag = useRef<{ y: number; height: number } | null>(null);
  // 有存過自己的預設值就用它，沒有才用原廠值
  const [saved, setSaved] = useState(() => loadPreferences(defaultSettings));
  // 水平線跟著影片走：用這支影片的軌跡算初始高度，算不出來才用存過的值
  const [autoLine] = useState(() => initialLine(trackResult(source, true, speed), (saved?.settings ?? defaultSettings).blade));
  const startSettings = (from: Settings) => autoLine === null ? from : { ...from, line: autoLine };
  const [settings, setSettings] = useState(() => startSettings(saved?.settings ?? defaultSettings));
  const { line, lineVisible, smoothing, fill, frames, blade, style } = settings;
  // 重設前的內容，按一次可以拿回來；之後有任何修改就作廢
  const [undo, setUndo] = useState<{ settings: Settings; logo: ImageBitmap | null } | null>(null);
  const change = (patch: Partial<Settings>) => {
    setUndo(null);
    setPreferenceNote('');
    setSettings(current => ({ ...current, ...patch }));
  };
  const [tab, setTab] = useState<'data' | 'edit'>('data');
  const editing = tab === 'edit';
  const [selected, setSelected] = useState<Layer>('data');
  // 使用者自己選的圖；沒選就用內建的中心 logo
  const [logo, setLogo] = useState<ImageBitmap | null>(null);
  const [builtinLogo, setBuiltinLogo] = useState<ImageBitmap | null>(null);
  const shownLogo = logo ?? builtinLogo;

  useEffect(() => {
    let cancelled = false;
    void logoFromData(sstcLogo).then(image => { if (!cancelled) setBuiltinLogo(image); }, () => {});
    return () => { cancelled = true; };
  }, []);
  const [preferenceNote, setPreferenceNote] = useState('');
  const [metric, setMetric] = useState('rate');
  const [dock, setDock] = useState<'chart' | 'table'>('chart');
  const [chartBelow, setChartBelow] = useState(tall.matches);

  useEffect(() => {
    const sync = () => setChartBelow(tall.matches);
    tall.addEventListener('change', sync);
    return () => tall.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    if (!saved?.logo) return;
    let cancelled = false;
    void logoFromData(saved.logo).then(image => { if (!cancelled) setLogo(image); }, () => {});
    return () => { cancelled = true; };
    // 只在開啟時讀一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function remember() {
    const preferences = { settings, logo: logo ? logoToData(logo) : null };
    const ok = savePreferences(preferences);
    if (ok) setSaved(preferences);
    setPreferenceNote(ok ? '已記住，下次開啟會用這套設定。' : '瀏覽器不允許儲存（可能是無痕模式）。');
  }

  function forget() {
    clearPreferences();
    setSaved(null);
    setPreferenceNote('已忘記，下次開啟用原廠設定。');
  }

  // 重設回到自己的預設值；沒存過就是原廠值
  function reset() {
    setPreferenceNote('');
    if (undo) { setSettings(undo.settings); setLogo(undo.logo); setUndo(null); return; }
    setUndo({ settings, logo });
    setSettings(startSettings(saved?.settings ?? defaultSettings));
    setLogo(null);
    if (saved?.logo) void logoFromData(saved.logo).then(setLogo, () => {});
  }
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const fullscreenButton = useRef<HTMLButtonElement>(null);
  const reminder = useRef<HTMLDialogElement>(null);
  const reminderTitle = useId();
  const reminderDetails = useId();
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(100);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [nativeFullscreen, setNativeFullscreen] = useState(false);
  const [viewportFullscreen, setViewportFullscreen] = useState(false);
  const fullscreen = nativeFullscreen || viewportFullscreen;
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);

  const result = useMemo(() => trackResult(source, smoothing, speed, fill), [source, smoothing, speed, fill]);
  const settledLine = useDeferredValue(line);
  const settledBlade = useDeferredValue(blade);
  const strokes = useMemo(() => strokeStats(result, lineVisible ? settledLine : null, settledBlade), [result, lineVisible, settledLine, settledBlade]);
  const phases = useMemo(() => paddlePhases(result, settledLine, settledBlade), [result, settledLine, settledBlade]);
  const scene = useMemo<Scene>(() => ({
    result, strokes, style, blade, frames, logo: shownLogo, level: line, line: lineVisible ? line : null,
  }), [result, strokes, style, blade, frames, shownLogo, line, lineVisible]);
  const exporter = useExport(file, scene, onVideoSaved);
  const frameTime = useMemo(() => {
    const gaps = result.frames.slice(1, 200).map((row, index) => row[0] - result.frames[index][0]).filter(gap => gap > 0).sort((a, b) => a - b);
    return gaps[gaps.length >> 1] ?? 1 / 30;
  }, [result]);

  const noStrokeReason = !lineVisible ? '槳頭往返不足連續 3 槳。'
    : phases.events.length ? '偵測到入水、出水，但不足連續 3 槳。'
    : phases.tipCrossed ? '槳尖曾穿越水平線，但沒有完整的入水或出水。請確認藍點與水平線的位置。'
    : phases.interrupted ? '追蹤中途斷掉，沒有完整的入水或出水。'
    : '未偵測到入水或出水。請確認水平線與槳葉延伸比例。';

  const showReminder = pendingPick !== null;
  useEffect(() => {
    const dialog = reminder.current;
    if (showReminder && dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); };
  }, [showReminder]);

  // 指標在影片上的位置（0–1）
  function videoPoint(event: PointerEvent) {
    const layer = widgetCanvas.current;
    const player = video.current;
    if (!layer || !player?.videoWidth) return null;
    const area = layer.getBoundingClientRect();
    const fit = Math.min(area.width / player.videoWidth, area.height / player.videoHeight);
    const width = player.videoWidth * fit;
    const height = player.videoHeight * fit;
    return { x: (event.clientX - area.left - (area.width - width) / 2) / width,
      y: (event.clientY - area.top - (area.height - height) / 2) / height };
  }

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

  function toggle() {
    void (video.current?.paused ? video.current.play() : video.current?.pause());
  }

  function stepFrame(direction: number) {
    const player = video.current;
    if (!player) return;
    player.pause();
    // 多加一點點，避免浮點誤差落在前一格
    seek((Math.round(player.currentTime / frameTime) + direction) * frameTime + 0.001);
  }

  // 沒有完整划槳時，改用入水時間跳
  function stepStroke(direction: number) {
    const marks = strokes.length ? strokes.map(stroke => stroke.start)
      : phases.events.filter(event => event.type === 'entry').map(event => event.time);
    const now = video.current?.currentTime ?? 0;
    const target = direction > 0 ? marks.find(mark => mark > now + 0.05) : [...marks].reverse().find(mark => mark < now - 0.2);
    if (target !== undefined) seek(target + 0.001);
  }

  // 指標下的小工具；座標是影片像素
  function widgetAt(event: PointerEvent) {
    const point = videoPoint(event);
    const player = video.current;
    if (!point || !player) return null;
    const x = point.x * player.videoWidth;
    const y = point.y * player.videoHeight;
    const inside = (box: Omit<Box, 'kind'>) => x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
    return { point, hit: boxes.current.find(inside), slot: editing ? slots.current.find(inside) : undefined };
  }

  const patchWidget = (kind: WidgetKind, patch: Partial<Widget>) => setSettings(current => ({ ...current,
    style: { ...current.style, widgets: { ...current.style.widgets, [kind]: { ...current.style.widgets[kind], ...patch } } } }));

  // 放開時：拖到別的象限就換角落，留在原角落就保留微調的位置
  function dropWidget() {
    const drag = widgetDrag.current;
    widgetDrag.current = null;
    const player = video.current;
    const box = drag && boxes.current.find(item => item.kind === drag.kind);
    if (!drag?.moved || !box || !player) return;
    const corner = `${(box.y + box.height / 2) / player.videoHeight < 0.5 ? 't' : 'b'}${(box.x + box.width / 2) / player.videoWidth < 0.5 ? 'l' : 'r'}` as Corner;
    setSettings(current => {
      const item = current.style.widgets[drag.kind];
      const clamp = (value: number) => Math.round(Math.max(offsetRange[0], Math.min(offsetRange[1], value)) * 10) / 10;
      const widgets = corner !== drag.widgets[drag.kind].corner ? moveWidget(drag.widgets, drag.kind, corner)
        : { ...current.style.widgets, [drag.kind]: { ...item, dx: clamp(item.dx), dy: clamp(item.dy) } };
      return { ...current, style: { ...current.style, widgets } };
    });
  }

  // 編輯畫面選中小工具時方向鍵微調位置（Shift 走大步），水平線用上下鍵。回傳 false 表示按鍵沒被用掉
  function nudge(key: string, large: boolean) {
    if (!editing) return false;
    const x = key === 'ArrowLeft' ? -1 : key === 'ArrowRight' ? 1 : 0;
    const y = key === 'ArrowUp' ? -1 : key === 'ArrowDown' ? 1 : 0;
    if (selected === 'water') {
      if (!lineVisible || !y) return false;
      change({ line: Math.max(0, Math.min(100, line + y * (large ? 5 : 1))) });
      return true;
    }
    if (selected === 'paddle' || !style.widgets[selected].on) return false;
    const item = style.widgets[selected];
    const step = large ? 2 : 0.2;
    const clamp = (value: number) => Math.round(Math.max(offsetRange[0], Math.min(offsetRange[1], value)) * 10) / 10;
    // dx、dy 是從所在角落往內量的，右側與下方的角落方向相反
    patchWidget(selected, {
      dx: clamp(item.dx + x * step * (item.corner.endsWith('l') ? 1 : -1)),
      dy: clamp(item.dy + y * step * (item.corner.startsWith('t') ? 1 : -1)),
    });
    setUndo(null);
    return true;
  }

  // 滑鼠點過的按鈕會留著焦點，這時空白鍵仍然要能播放；用 Tab 移過去的才留給按鈕
  const clicked = useRef(false);
  useEffect(() => {
    const pointer = () => { clicked.current = true; };
    const keyboard = (event: KeyboardEvent) => { if (event.key === 'Tab') clicked.current = false; };
    window.addEventListener('pointerdown', pointer, true);
    window.addEventListener('keydown', keyboard, true);
    return () => {
      window.removeEventListener('pointerdown', pointer, true);
      window.removeEventListener('keydown', keyboard, true);
    };
  }, []);

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || !(event.target instanceof Element)) return;
      // 打字、拖拉桿、看表格、開著對話框時，按鍵留給原本的元件
      if (event.target.closest('input, select, textarea, [role=slider], dialog, [aria-label=逐槳表格]')) return;
      // 彈窗開著時，即使焦點掉到頁面上也不能動到後面的影片
      if (document.querySelector('dialog:modal')) return;
      if (event.code === 'Space') {
        if (!clicked.current && event.target.closest('button, summary, a')) return;
        event.preventDefault();
        toggle();
      } else if (event.key.startsWith('Arrow') && nudge(event.key, event.shiftKey)) {
        event.preventDefault();
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        const direction = event.key === 'ArrowLeft' ? -1 : 1;
        if (event.shiftKey) stepStroke(direction); else stepFrame(direction);
      }
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  });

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
    const top = widgetCanvas.current;
    const ctx = layer?.getContext('2d');
    const topCtx = top?.getContext('2d');
    if (!player || !layer || !top || !ctx || !topCtx) return;
    let callback = 0;

    const draw = (time: number) => {
      if (!layer.clientWidth || !layer.clientHeight || !player.videoWidth || !player.videoHeight) return;
      const ratio = Math.min(window.devicePixelRatio, 2);
      const width = Math.round(layer.clientWidth * ratio);
      const height = Math.round(layer.clientHeight * ratio);
      for (const element of [layer, top]) {
        if (element.width !== width || element.height !== height) {
          element.width = width;
          element.height = height;
        }
      }
      const fit = Math.min(width / player.videoWidth, height / player.videoHeight);
      const displayedWidth = player.videoWidth * fit;
      const displayedHeight = player.videoHeight * fit;
      const reference = waterlineArea.current;
      if (reference) {
        reference.style.insetInline = `${(width - displayedWidth) / width * 50}%`;
        reference.style.insetBlock = `${(height - displayedHeight) / height * 50}%`;
        reference.style.setProperty('--video-height-ratio', String(displayedHeight / height));
      }
      // 槳影和小工具分兩層畫布
      for (const [context, paint] of [[ctx, drawTrack], [topCtx, drawWidgets]] as const) {
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.clearRect(0, 0, width, height);
        context.translate((width - displayedWidth) / 2, (height - displayedHeight) / 2);
        const painted = paint(context, scene, time, displayedWidth, displayedHeight);
        if (!painted) continue;
        const scale = player.videoWidth / displayedWidth;
        boxes.current = painted.map(box => ({ kind: box.kind, x: box.x * scale, y: box.y * scale, width: box.width * scale, height: box.height * scale }));
        slots.current = [];
        if (!editing) continue;
        context.strokeStyle = '#fff';
        context.lineWidth = 1.5 * ratio;
        for (const box of painted) {
          context.setLineDash(box.kind === selected ? [] : [5 * ratio, 4 * ratio]);
          context.strokeRect(box.x, box.y, box.width, box.height);
        }
        context.setLineDash([]);
        const chosen = painted.find(box => box.kind === selected);
        if (!chosen) continue;
        const taken = new Set(Object.values(scene.style.widgets).filter(item => item.on).map(item => item.corner));
        const gap = 12 * displayedWidth / 960;
        for (const corner of corners.filter(item => !taken.has(item))) {
          const x = corner.endsWith('l') ? gap : displayedWidth - gap - chosen.width;
          const y = corner.startsWith('t') ? gap : displayedHeight - gap - chosen.height;
          context.fillStyle = '#0007';
          context.fillRect(x, y, chosen.width, chosen.height);
          context.strokeStyle = '#fff8';
          context.strokeRect(x, y, chosen.width, chosen.height);
          slots.current.push({ corner, x: x * scale, y: y * scale, width: chosen.width * scale, height: chosen.height * scale });
        }
      }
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
  }, [scene, editing, selected]);

  const waterlineTop = `${line}%`;

  function fixWaterline() {
    change({ lineVisible: true });
    setTab('edit');
    setSelected('water');
  }

  const exportStatus = (
    <>
      {exporter.percent !== null && <div className="export-status">
        <span>匯出中 {exporter.percent}%</span>
        <progress aria-label="影片匯出進度" value={exporter.percent} max={100} />
        <button type="button" className="button button-outline" onClick={exporter.cancel}>取消匯出</button>
      </div>}
      {exporter.saving && exporter.percent === null && <div className="export-status">
        <span role="status">請在雲端視窗完成儲存…</span>
        <progress aria-label="雲端儲存中" />
        <button type="button" className="button button-outline" onClick={exporter.cancel}>取消</button>
      </div>}
      {exporter.note && <p className="hint" role="status">{exporter.note}</p>}
      {exporter.failed && <p className="error" role="alert">匯出失敗，請改用新版 Chrome 或 Edge 再試一次。</p>}
    </>
  );

  return (
    <section className="workbench" aria-label="分析結果">
      <div className="bench-main">
      {error && <p className="error" role="alert">瀏覽器無法播放這支影片，請改用可播放的 H.264 MP4。</p>}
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
      <div ref={videoFrame} className={"result-video-frame"}
        onPointerDownCapture={event => {
          if (event.button !== 0 || (event.target as Element).closest('button')) return;
          const found = widgetAt(event);
          if (!found) return;
          const { point, hit, slot } = found;
          if (!editing || (!hit && !slot)) return; // 播放時的點擊留給影片
          event.stopPropagation();
          suppressVideoClick.current = true;
          setUndo(null);
          if (hit) {
            event.currentTarget.setPointerCapture(event.pointerId);
            widgetDrag.current = { kind: hit.kind, x: point.x, y: point.y, widgets: style.widgets, moved: false };
            setSelected(hit.kind);
          } else if (slot && selected !== 'water' && selected !== 'paddle') {
            change({ style: { ...style, widgets: moveWidget(style.widgets, selected, slot.corner) } });
          }
        }}
        onPointerMove={event => {
          const drag = widgetDrag.current;
          if (!drag) {
            const found = widgetAt(event);
            event.currentTarget.dataset.over = found?.slot ? 'slot' : !found?.hit ? '' : editing ? 'widget'
              : '';
            return;
          }
          const point = videoPoint(event);
          if (!point) return;
          const area = event.currentTarget.getBoundingClientRect();
          if (!drag.moved && Math.hypot((point.x - drag.x) * area.width, (point.y - drag.y) * area.height) < 4) return;
          drag.moved = true;
          const item = drag.widgets[drag.kind];
          patchWidget(drag.kind, {
            dx: item.dx + (point.x - drag.x) * 100 * (item.corner.endsWith('l') ? 1 : -1),
            dy: item.dy + (point.y - drag.y) * 100 * (item.corner.startsWith('t') ? 1 : -1),
          });
        }}
        onLostPointerCapture={event => { if (event.target === event.currentTarget) dropWidget(); }}>
        <div className="result-image">
        <video ref={video} className="video-preview" aria-label="船槳軌跡影片" playsInline preload="metadata" onError={() => setError(true)}
          onPointerDown={() => { suppressVideoClick.current = false; }}
          onClick={() => { if (!suppressVideoClick.current) toggle(); }}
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
        <canvas ref={widgetCanvas} className="paddle-overlay" aria-hidden="true" />
        {lineVisible && editing && (
          <div ref={waterlineArea} className="waterline-area" style={{ '--waterline-top': waterlineTop } as CSSProperties}>
            <button type="button" className="waterline-handle"
              aria-label={`調整入水水平參考線，目前高度 ${Math.round(100 - line)}%`}
              onPointerDown={(event) => {
                lineDrag.current = { y: event.clientY, height: line };
                event.currentTarget.setPointerCapture(event.pointerId);
                setSelected('water');
              }}
              onPointerMove={(event) => {
                const start = lineDrag.current;
                if (!start || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
                const box = waterlineArea.current?.getBoundingClientRect();
                if (box?.height) change({ line: Math.max(0, Math.min(100, start.height + (event.clientY - start.y) / box.height * 100)) });
              }}
              onLostPointerCapture={() => { lineDrag.current = null; }}
              onKeyDown={(event) => {
                if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                event.preventDefault();
                const direction = event.key === 'ArrowUp' ? -1 : 1;
                setSettings(current => ({ ...current, line: Math.max(0, Math.min(100, current.line + direction)) }));
              }}
            ><span className="waterline-grip" aria-hidden="true"><i /></span></button>
          </div>
        )}
      </div>
      </div>
      <Transport video={video} fullscreenButton={fullscreenButton} playing={playing} time={time} duration={duration}
        volume={volume} rate={playbackRate} fullscreen={fullscreen} onVolume={setVolume} onToggle={toggle} onSeek={seek}
        onHold={holdPlayback} onFrame={stepFrame} onStroke={stepStroke} onFullscreen={() => void toggleFullscreen()} />
      </div>
      <StrokeTimeline strokes={strokes} events={lineVisible ? phases.events : []} emptyMessage={noStrokeReason} duration={duration} time={time}
        onSeek={seek} onHold={holdPlayback} onFix={fixWaterline} />
      {chartBelow && strokes.length > 0 && <div className="chart-dock">
        <Segmented label="影片下方內容" value={dock} onChange={setDock} options={[['chart', '折線圖'], ['table', '逐槳表格']]} />
        {dock === 'chart' ? <StrokeChart strokes={strokes} selected={metric} onSeek={seek} fill />
          : <div className="stroke-stats-table"><StrokeTable strokes={strokes} onSeek={seek} /></div>}
      </div>}
      </div>

      <aside className="bench-side" aria-label="數據與畫面設定">
        <div className="side-head">
          <Segmented label="側欄內容" value={tab} onChange={setTab} options={[['data', '數據分析'], ['edit', '編輯畫面']]} />
        </div>
        <div className="side-body">
          {editing
            ? <Inspector conflicts={result.conflicts ?? 0} settings={settings} selected={selected} onChange={change} onSelect={setSelected}
              canUndo={!!undo} onReset={reset} hasPreferences={!!saved} note={preferenceNote}
              onRemember={remember} onForget={forget}
              onLogo={image => {
                if (!image) { setLogo(null); return; }
                void createImageBitmap(image).then(setLogo, () => setLogo(null));
              }} />
            : <StrokePanel strokes={strokes} time={time} onSeek={seek} onFix={fixWaterline}
              metric={metric} onMetric={setMetric} chart={!chartBelow} />}
        </div>
        <div className="side-foot">
          {!exporting && exportStatus}
          {feedback}
          <button type="button" className="button button-primary" onClick={() => setExporting(true)}>匯出…</button>
        </div>
      </aside>

      {exporting && <ExportDialog file={file} scene={scene} duration={duration} onClose={() => setExporting(false)}
        actions={range => <>
          {!exporter.busy && <>
            <button type="button" className="button button-primary" onClick={() => exporter.download(range)}>下載影片</button>
            {ticket && <button type="button" className="button button-outline" onClick={() => exporter.videoToCloud(range)}>影片存到雲端</button>}
          </>}
          {exportStatus}
        </>}
        files={<>
          <button type="button" className="button button-outline" disabled={!strokes.length}
            onClick={() => saveLocal(strokesCsv(strokes), `${exporter.baseName}_每槳數據.csv`)}>下載每槳數據（CSV）</button>
          {ticket && <>
            <button type="button" className="button button-outline"
              onClick={() => saveLocal(paddleCsv(result), `${exporter.baseName}_槳座標.csv`)}>下載槳座標（CSV）</button>
            <button type="button" className="button button-outline" disabled={exporter.busy}
              onClick={() => exporter.fileToCloud(`${exporter.baseName}_槳座標.csv`, paddleCsv(result))}>槳座標存到雲端</button>
          </>}
        </>} />}
      <dialog ref={reminder} {...onBackdrop(() => onDismissReminder())} className="app-dialog save-reminder" aria-labelledby={reminderTitle} aria-describedby={reminderDetails}
        onCancel={event => { event.preventDefault(); onDismissReminder(); }}>
        <h2 id={reminderTitle}>{videoSaved ? '影片已開始下載' : '要先下載這次的分析影片嗎？'}</h2>
        <p id={reminderDetails}>{videoSaved ? '可以留在這裡查看結果，或繼續離開。' : '離開後，這次的分析結果將無法再開啟。'}</p>
        {exporter.percent !== null && <p role="status">正在匯出影片… {exporter.percent}%</p>}
        {exporter.percent !== null && <progress aria-label="影片匯出進度" value={exporter.percent} max={100} />}
        {exporter.failed && !videoSaved && <p className="error" role="alert">匯出失敗。你可以重試或留在這裡查看結果。</p>}
        <div className="save-reminder-actions">
          <button type="button" className="button button-outline" autoFocus onClick={onDismissReminder}>留在此頁</button>
          <button type="button" className={`button ${videoSaved ? 'button-primary' : 'button-outline'}`}
            onClick={() => { reminder.current?.close(); onDismissReminder(); pendingPick?.(); }}>
            {videoSaved ? '繼續離開' : '捨棄並離開'}
          </button>
          {!videoSaved && <button type="button" className="button button-primary"
            disabled={exporter.busy} onClick={() => exporter.download()}>下載槳影影片</button>}
        </div>
      </dialog>
    </section>
  );
}
