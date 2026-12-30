import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { clock } from './strokeMetrics';

type Edge = 'start' | 'end';
type Props = {
  src: string; duration: number; start: number; end: number; time: number;
  onTrim: (start: number, end: number) => void;
  onSeek: (time: number) => void;
  showLength?: boolean; // 在起訖時間中間顯示保留長度
};

const thumbnails = 10;

// 一條時間軸：兩端把手決定保留範圍，中間點選或拖曳是看畫面
export function TrimBar({ src, duration, start, end, time, onTrim, onSeek, showLength }: Props) {
  const track = useRef<HTMLDivElement>(null);
  const dragging = useRef<Edge | 'head' | null>(null);
  const strip = useFilmstrip(src, duration);
  const percent = (seconds: number) => `${Math.max(0, Math.min(100, seconds / (duration || 1) * 100))}%`;

  // 起點和終點至少相隔一秒
  function move(edge: Edge, value: number) {
    const next = edge === 'start' ? Math.max(0, Math.min(value, end - 1)) : Math.min(duration, Math.max(value, start + 1));
    onTrim(edge === 'start' ? next : start, edge === 'end' ? next : end);
    onSeek(next);
  }

  function drag(event: PointerEvent) {
    const area = track.current?.getBoundingClientRect();
    if (!dragging.current || !area?.width) return;
    const at = Math.max(0, Math.min(1, (event.clientX - area.left) / area.width)) * duration;
    if (dragging.current === 'head') onSeek(at);
    else move(dragging.current, at);
  }

  function key(edge: Edge, event: KeyboardEvent) {
    const value = edge === 'start' ? start : end;
    const step = event.shiftKey ? 1 : 0.1;
    const next = event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? value - step
      : event.key === 'ArrowRight' || event.key === 'ArrowUp' ? value + step
      : event.key === 'Home' ? 0 : event.key === 'End' ? duration : null;
    if (next === null) return;
    event.preventDefault();
    move(edge, next);
  }

  return (
    <div className="trim">
      <div ref={track} className="trim-track"
        onPointerDown={event => {
          if (event.button !== 0) return;
          const edge = (event.target as HTMLElement).dataset.edge as Edge | undefined;
          dragging.current = edge ?? 'head';
          event.currentTarget.setPointerCapture(event.pointerId);
          if (!edge) drag(event);
        }}
        onPointerMove={drag}
        onLostPointerCapture={() => { dragging.current = null; }}>
        <div className="trim-strip" aria-hidden="true">{strip.map((image, index) => <img key={index} src={image} alt="" draggable={false} />)}</div>
        <div className="trim-shade" style={{ left: 0, width: percent(start) }} />
        <div className="trim-shade" style={{ left: percent(end), right: 0 }} />
        <div className="trim-range" style={{ left: percent(start), width: percent(end - start) }} />
        <div className="trim-head" style={{ left: percent(time) }} />
        {(['start', 'end'] as const).map(edge => {
          const value = edge === 'start' ? start : end;
          return <div key={edge} className={`trim-handle is-${edge}`} data-edge={edge} role="slider" tabIndex={0}
            aria-label={edge === 'start' ? '起點' : '終點'} aria-valuemin={0} aria-valuemax={duration}
            aria-valuenow={value} aria-valuetext={clock(value)} style={{ left: percent(value) }}
            onKeyDown={event => key(edge, event)} />;
        })}
      </div>
      <div className="trim-times">
        <span>起點 {clock(start)}</span>
        <button type="button" className="button button-outline" onClick={() => move('start', time)}>從目前位置開始</button>
        {showLength && <strong>長度 {clock(end - start)}</strong>}
        <button type="button" className="button button-outline" onClick={() => move('end', time)}>到目前位置結束</button>
        <span>終點 {clock(end)}</span>
      </div>
    </div>
  );
}

// 另開一個 video 逐點截圖，不打擾正在預覽的那個
function useFilmstrip(src: string, duration: number) {
  const [images, setImages] = useState<string[]>([]);
  useEffect(() => {
    setImages([]);
    if (!src || !duration) return;
    const video = document.createElement('video');
    const canvas = document.createElement('canvas');
    const done: string[] = [];
    let stopped = false;
    const next = () => { video.currentTime = duration * (done.length + 0.5) / thumbnails; };
    video.muted = true;
    video.preload = 'auto';
    video.onloadeddata = next;
    video.onseeked = () => {
      if (stopped || !video.videoWidth) return;
      canvas.height = 72;
      canvas.width = Math.round(72 * video.videoWidth / video.videoHeight);
      canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
      done.push(canvas.toDataURL('image/jpeg', 0.6));
      setImages([...done]);
      if (done.length < thumbnails) next();
    };
    video.src = src;
    return () => { stopped = true; video.removeAttribute('src'); video.load(); };
  }, [src, duration]);
  return images;
}
