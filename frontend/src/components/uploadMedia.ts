import { BlobSource, Input, MP4, QTFF } from 'mediabunny';
import { planUpload } from './uploadPlan';

export { planUpload };
export const MAX_UPLOAD_BYTES = 512 * 1024 * 1024;

export async function inspectVideo(file: File) {
  const input = new Input({ source: new BlobSource(file), formats: [MP4, QTFF] });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error('找不到可讀取的影片畫面。');
    const [width, height, codec, metadata, stats] = await Promise.all([
      track.getDisplayWidth(), track.getDisplayHeight(), track.getCodec(), input.getDurationFromMetadata(),
      track.computePacketStats(120),
    ]);
    const duration = metadata ?? await input.computeDuration();
    if (Math.min(width, height) < 720) throw new Error(`這支影片是 ${width}×${height}，請選擇畫質至少 720p 的影片。`);
    if (Math.max(width, height) * 720 / Math.min(width, height) > 1920) {
      throw new Error('這支影片的畫面太寬或太長，縮小後畫質會低於 720p，請先裁切畫面。');
    }
    return { width, height, codec, duration, fps: stats.averagePacketRate, bitrate: file.size * 8 / duration };
  } finally {
    input.dispose();
  }
}
