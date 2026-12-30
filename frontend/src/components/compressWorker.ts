import { BlobSource, BufferTarget, Conversion, Input, MP4, Mp4OutputFormat, Output, QTFF, type VideoSample } from 'mediabunny';
import type { UploadPlan } from './uploadPlan';

export type CompressMessage = { percent: number } | { video: Blob } | { error: string; reason?: string };
type Request = { file: File; plan: UploadPlan };

const send = (message: CompressMessage) => self.postMessage(message);

async function compress({ file, plan }: Request) {
  const input = new Input({ source: new BlobSource(file), formats: [MP4, QTFF] });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || (!plan.copy && !await track.canDecode())) {
      send({ error: '這個瀏覽器無法讀取這支影片。請在 iPhone 或其他支援的裝置上轉檔，或先匯出成 H.264 MP4。' });
      return;
    }
    const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
    const { speed, width, height, bitrate, maxFps } = plan;
    let slot = -1;
    // 抽幀和調速都在這裡做。函式庫的 frameRate 會把調速後的時間戳對齊回原取樣率，造成兩幀同一時間
    const retime = (sample: VideoSample) => {
      const time = sample.timestamp / speed;
      if (maxFps !== null) {
        const next = Math.floor(time * maxFps + 0.25);
        if (next <= slot) return null;
        slot = next;
      }
      const retimed = sample.clone();
      retimed.setTimestamp(time);
      retimed.setDuration(maxFps === null ? sample.duration / speed : 1 / maxFps);
      return retimed;
    };
    const conversion = await Conversion.init({
      input, output, tracks: 'primary',
      trim: plan.trim ?? undefined,
      copy: plan.copy ? { mode: 'forced', shiftTolerance: Infinity, boundaryPolicy: 'expand' } : false,
      video: plan.copy ? {} : {
        codec: 'avc', bitrate, width, height, fit: 'contain',
        forceTranscode: true, allowTransformationMetadata: false,
        ...(speed === 1 && maxFps === null ? {} : { process: retime, processedWidth: width, processedHeight: height }),
      },
      // 調速後聲音會變調，不保留
      audio: speed !== 1 ? { discard: true } : plan.copy ? {} : { codec: 'aac', bitrate: 128_000 },
    });
    if (!conversion.utilizedTracks.some(item => item.isVideoTrack())
      || (speed === 1 && await input.getPrimaryAudioTrack() && !conversion.utilizedTracks.some(item => item.isAudioTrack()))) {
      throw new Error('Browser cannot encode the video or audio');
    }
    conversion.onProgress = progress => send({ percent: Math.min(99, Math.floor(progress * 100)) });
    await conversion.execute();
    const buffer = output.target.buffer;
    if (!buffer?.byteLength) throw new Error('Empty video');
    send({ video: new Blob([buffer], { type: 'video/mp4' }) });
  } finally {
    input.dispose();
  }
}

self.onmessage = ({ data }: MessageEvent<Request>) => {
  void compress(data).catch((reason) => send({ error: '此瀏覽器無法完成轉檔。請先將影片匯出為 720p 至 1080p 的 H.264 MP4。', reason: String(reason?.stack ?? reason) }));
};
