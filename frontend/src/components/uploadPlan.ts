// 上傳前要對影片做什麼。純計算，不碰瀏覽器 API。
export type VideoDetails = { width: number; height: number; codec: string | null; duration: number; fps: number; bitrate: number };
export type PrepareSettings = { start: number; end: number; speed: number; compress: boolean };
export type UploadPlan = {
  process: boolean; // false 代表原檔直接上傳
  copy: boolean; // 不重新編碼，直接複製原本的影音資料
  trim: { start: number; end: number } | null;
  speed: number;
  width: number; height: number; bitrate: number;
  maxFps: number | null; // 調整後超過這個幀率就抽幀；null 代表保留原本的幀
  duration: number; // 上傳版本的長度（秒）
};

export const MIN_SPEED = 0.25;
export const MAX_SPEED = 4;
export const MAX_SECONDS = 300;
const maxFps = 30;
const compressedBitrate = 6_000_000;

export function planUpload(name: string, video: VideoDetails, settings: PrepareSettings): UploadPlan {
  const short = Math.min(video.width, video.height);
  const long = Math.max(video.width, video.height);
  const { speed, compress } = settings;
  const trimmed = settings.start > 0.05 || settings.end < video.duration - 0.05;
  const shrink = compress && (short > 720 || video.bitrate > compressedBitrate * 1.1 || video.fps > maxFps + 1);
  const playable = video.codec === 'avc' && short <= 1080 && long <= 1920;
  const copy = !shrink && speed === 1 && playable;
  const process = !copy || trimmed || !/\.mp4$/i.test(name);
  const scale = Math.min(1, (compress ? 720 : 1080) / short, 1920 / long);
  // 用四捨五入，避免 719.999 被捨成 718 而低於伺服器下限
  const even = (value: number) => Math.round(value * scale / 2) * 2;
  // 沒勾壓縮時盡量保留畫質；HEVC 轉 H.264 需要較高的位元率
  const source = video.bitrate * (video.codec === 'avc' ? 1 : 1.5);
  return {
    process, copy,
    trim: trimmed ? { start: settings.start, end: settings.end } : null,
    speed,
    width: even(video.width), height: even(video.height),
    bitrate: Math.round(compress ? Math.min(compressedBitrate, Math.max(source, 2_000_000))
      : Math.min(16_000_000, Math.max(source, compressedBitrate))),
    // 調快時抽幀；調慢只拉長時間戳，不補幀
    maxFps: !copy && video.fps * speed > maxFps + 1 ? maxFps : null,
    duration: (settings.end - settings.start) / speed,
  };
}
