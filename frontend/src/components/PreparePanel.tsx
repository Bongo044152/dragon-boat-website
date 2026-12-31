import { useEffect, useRef, useState, type ReactNode } from 'react';
import { SpeedControl, Switch, PlayIcon } from './controls';
import { clock } from './strokeMetrics';
import { TrimBar } from './TrimBar';
import { MAX_SECONDS, type PrepareSettings, type UploadPlan, type VideoDetails } from './uploadPlan';

type Props = {
  file: File; details: VideoDetails; settings: PrepareSettings; plan: UploadPlan;
  onChange: (settings: PrepareSettings) => void;
  children: ReactNode; // 送出按鈕
};

export function PreparePanel({ file, details, settings, plan, onChange, children }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const [url, setUrl] = useState('');
  const [unplayable, setUnplayable] = useState(false);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const { start, end, speed, compress } = settings;
  const { duration } = details;

  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    setUnplayable(false);
    return () => URL.revokeObjectURL(next);
  }, [file]);

  useEffect(() => {
    if (video.current) video.current.playbackRate = speed;
  }, [speed, url]);

  function seek(next: number) {
    setTime(next);
    if (video.current) video.current.currentTime = next;
  }

  // 預覽只播放保留的範圍
  function toggle() {
    const player = video.current;
    if (!player) return;
    if (!player.paused) { player.pause(); return; }
    if (player.currentTime < start || player.currentTime >= end - 0.05) player.currentTime = start;
    void player.play();
  }

  useEffect(() => {
    if (!playing) return;
    let animation = 0;
    const tick = () => {
      const player = video.current;
      if (!player) return;
      if (player.currentTime >= end) player.pause();
      setTime(player.currentTime);
      animation = requestAnimationFrame(tick);
    };
    animation = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animation);
  }, [playing, end]);

  return (
    <section className="prepare" aria-label="上傳前作業">
      <div className="prepare-stage">
        {url && !unplayable && <div className="preview-click">
          <video ref={video} className="prepare-preview" src={url} playsInline muted preload="auto"
          aria-label="裁剪預覽" onClick={toggle} onError={() => setUnplayable(true)}
          onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
          onSeeked={event => setTime(event.currentTarget.currentTime)}
          onLoadedMetadata={event => { event.currentTarget.playbackRate = speed; }} />
          {!playing && <span className="preview-badge"><PlayIcon playing={false} /></span>}
        </div>}
        {unplayable && <p className="hint">這個瀏覽器無法預覽這支影片，仍可在時間軸上設定起訖時間。</p>}
        <div className="trim-row">
          {!unplayable && <button type="button" className="button button-outline" aria-label={playing ? '暫停' : '播放保留範圍'} onClick={toggle}><PlayIcon playing={playing} /></button>}
          <TrimBar src={unplayable ? '' : url} duration={duration} start={start} end={end} time={time}
            onTrim={(from, to) => onChange({ ...settings, start: from, end: to })} onSeek={seek} />
        </div>
      </div>
      <div className="prepare-side">
        <h3>上傳設定</h3>
        <div className="field">
          <span className="field-label">速度</span>
          <SpeedControl value={speed} onChange={value => onChange({ ...settings, speed: value })} />
        </div>
        <label className="field-inline">壓縮成 720p（上傳較快）
          <Switch checked={compress} onChange={event => onChange({ ...settings, compress: event.currentTarget.checked })} />
        </label>
        <dl className="summary">
          <div><dt>原片</dt><dd>{details.width}×{details.height}・{clock(duration)}・{(file.size / 1048576).toFixed(1)}&nbsp;MiB</dd></div>
          <div><dt>上傳版本</dt><dd>{clock(plan.duration)}{plan.process && !plan.copy && `・${plan.width}×${plan.height}`}</dd></div>
        </dl>
        {speed !== 1 && <p className="hint">調速後不保留聲音，時間數據以調整後的影片計算。</p>}
        {plan.copy && plan.trim && <p className="hint">只裁剪，不重新編碼，畫質不變。</p>}
        {plan.duration > MAX_SECONDS && <p className="error" role="alert">上傳長度超過 5 分鐘，請再裁短或調快。</p>}
        {children}
      </div>
    </section>
  );
}
