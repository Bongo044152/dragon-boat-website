import { BlobSource, Input, MP4, QTFF } from 'mediabunny';

export const MAX_UPLOAD_BYTES = 512 * 1024 * 1024;

export async function inspectVideo(file: File) {
  const input = new Input({ source: new BlobSource(file), formats: [MP4, QTFF] });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error('找不到可讀取的影片畫面。');
    const [width, height, codec, duration] = await Promise.all([
      track.getDisplayWidth(), track.getDisplayHeight(), track.getCodec(), input.getDurationFromMetadata(),
    ]);
    if (duration !== null && duration > 300) throw new Error('影片超過 5 分鐘，請先裁短。');
    if (Math.min(width, height) < 720) throw new Error(`這支影片是 ${width}×${height}，請選擇畫質至少 720p 的影片。`);
    const scale = Math.min(1, 1080 / Math.min(width, height), 1920 / Math.max(width, height));
    const target = scale < 1 ? [width, height].map(n => Math.floor(n * scale / 2) * 2)
      : [width, height].map(n => Math.floor(n / 2) * 2);
    if (Math.min(...target) < 720) throw new Error('這支影片的畫面太寬或太長，縮小後畫質會低於 720p，請先裁切畫面。');
    return {
      width, height, targetWidth: target[0], targetHeight: target[1],
      needsConversion: codec !== 'avc' || !/\.mp4$/i.test(file.name) || scale < 1 || file.size > MAX_UPLOAD_BYTES,
    };
  } finally {
    input.dispose();
  }
}
