import { BlobSource, BufferTarget, Conversion, Input, MP4, Mp4OutputFormat, Output, QTFF } from 'mediabunny';

export type CompressMessage = { percent: number } | { video: Blob } | { error: string; reason?: string };
type Request = { file: File; width: number; height: number };

const send = (message: CompressMessage) => self.postMessage(message);

async function compress({ file, width, height }: Request) {
  const input = new Input({ source: new BlobSource(file), formats: [MP4, QTFF] });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !await track.canDecode()) {
      send({ error: '這個瀏覽器無法讀取這支影片。請在 iPhone 或其他支援的裝置上轉檔，或先匯出成 H.264 MP4。' });
      return;
    }
    const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
    const conversion = await Conversion.init({
      input, output, tracks: 'primary',
      video: { codec: 'avc', bitrate: 6_000_000, width, height, fit: 'contain',
        forceTranscode: true, allowTransformationMetadata: false },
      audio: { codec: 'aac', bitrate: 128_000 },
    });
    if (!conversion.utilizedTracks.some(track => track.isVideoTrack())
      || (await input.getPrimaryAudioTrack() && !conversion.utilizedTracks.some(track => track.isAudioTrack()))) {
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
