import { useEffect, useRef, type RefObject } from 'react';
import { SpeedControl } from './controls';


type Props = {
  video: RefObject<HTMLVideoElement | null>;
  fullscreenButton: RefObject<HTMLButtonElement | null>;
  playing: boolean; time: number; duration: number; volume: number; rate: number; fullscreen: boolean;
  onVolume: (volume: number) => void;
  onToggle: () => void;
  onSeek: (time: number) => void;
  onHold: () => void;
  onFrame: (direction: number) => void;
  onStroke: (direction: number) => void;
  onFullscreen: () => void;
};

const skip = (flip: boolean) => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true" style={flip ? { rotate: '180deg' } : undefined}>
    <path d="M5 5l10 7-10 7zM16 5h3v14h-3z" />
  </svg>
);
const step = (flip: boolean) => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={flip ? { rotate: '180deg' } : undefined}>
    <path d="M9 6l6 6-6 6" />
  </svg>
);

export function Transport({ video, fullscreenButton, playing, time, duration, volume, rate, fullscreen,
  onVolume, onToggle, onSeek, onHold, onFrame, onStroke, onFullscreen }: Props) {
  const speedMenu = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    function dismissSpeedMenu(event: PointerEvent) {
      const menu = speedMenu.current;
      if (menu?.open && event.target instanceof Node && !menu.contains(event.target)) menu.open = false;
    }
    document.addEventListener('pointerdown', dismissSpeedMenu);
    return () => document.removeEventListener('pointerdown', dismissSpeedMenu);
  }, []);

  const iconButton = (label: string, keys: string, onClick: () => void, icon: React.ReactNode) => (
    <button type="button" className="button button-outline transport-icon" aria-label={label} title={`${label}（${keys}）`} onClick={onClick}>
      {icon}
    </button>
  );

  return (
    <div className="result-transport">
      <input className="playback-progress" type="range" aria-label="播放位置" min={0} max={duration || 1} step={0.01} value={time} disabled={!duration}
        onChange={event => onSeek(event.currentTarget.valueAsNumber)}
        onPointerDown={event => { if (event.button === 0) onHold(); }}
        onPointerMove={event => {
          // 只有停在圓點上才顯示左右拖動游標，其餘位置是一般點選。
          const input = event.currentTarget;
          const { left, width } = input.getBoundingClientRect();
          const thumb = left + 8 + (input.valueAsNumber / Number(input.max)) * (width - 16);
          input.style.cursor = Math.abs(event.clientX - thumb) <= 10 ? 'ew-resize' : 'pointer';
        }} />
      <div className="transport-row">
        {iconButton('上一槳', 'Shift＋←', () => onStroke(-1), skip(true))}
        {iconButton('上一格', '←', () => onFrame(-1), step(true))}
        {iconButton(playing ? '暫停' : '播放', '空白鍵', onToggle,
          <span className={playing ? 'pause-symbol' : 'play-symbol'} aria-hidden="true" />)}
        {iconButton('下一格', '→', () => onFrame(1), step(false))}
        {iconButton('下一槳', 'Shift＋→', () => onStroke(1), skip(false))}
        <span className="playback-time">{time.toFixed(1)} / {duration.toFixed(1)} 秒</span>
        <details ref={speedMenu} className="playback-rate" onBlur={event => {
          if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
        }} onKeyDown={event => {
          if (event.key !== 'Escape' || !event.currentTarget.open) return;
          event.preventDefault();
          event.currentTarget.open = false;
          event.currentTarget.querySelector('summary')?.focus({ preventScroll: true });
        }}>
          <summary aria-label={`播放速度，目前 ${rate} 倍`}>
            <span>{rate}<span className="playback-rate-times">×</span></span>
            <span className="playback-rate-chevron" aria-hidden="true" />
          </summary>
          <div className="playback-rate-options" role="group" aria-label="播放速度選項">
            <SpeedControl value={rate} onChange={value => { if (video.current) video.current.playbackRate = value; }} />
          </div>
        </details>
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
                onVolume(player.muted ? 0 : Math.round(player.volume * 100));
              }} />
            <span aria-hidden="true">{volume}%</span>
          </label>
        </div>
        <button ref={fullscreenButton} type="button" className="button button-outline transport-icon"
          aria-label={fullscreen ? '離開全螢幕' : '全螢幕'} title={fullscreen ? '離開全螢幕' : '全螢幕'} onClick={onFullscreen}>
          <span className={fullscreen ? 'fullscreen-symbol is-exit' : 'fullscreen-symbol'} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
