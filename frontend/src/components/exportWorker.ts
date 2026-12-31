import {
  ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output, QUALITY_HIGH,
} from 'mediabunny';
import { drawTrack, drawWidgets, type Scene } from './overlay';

export type ExportMessage = { percent: number } | { video: Blob } | { failed: true; reason: string };
export type TimeRange = { start: number; end: number };
type ExportRequest = { file: File; scene: Scene; trim?: TimeRange };

const send = (message: ExportMessage) => self.postMessage(message);

async function render({ file, scene, trim }: ExportRequest) {
  const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
  let canvas: OffscreenCanvas | undefined;
  const conversion = await Conversion.init({
    input: new Input({ source: new BlobSource(file), formats: ALL_FORMATS }),
    output,
    trim,
    audio: { codec: 'aac', bitrate: 128_000 },
    video: {
      codec: 'avc',
      quality: QUALITY_HIGH,
      forceTranscode: true,
      // 座標以旋轉後的畫面為準，所以旋轉要直接套進影格。
      allowTransformationMetadata: false,
      process: (sample) => {
        canvas ??= new OffscreenCanvas(sample.displayWidth, sample.displayHeight);
        const ctx = canvas.getContext('2d')!;
        const { width, height } = canvas;
        sample.draw(ctx, 0, 0, width, height);
        // 裁切後的時間戳從 0 起算，查座標要加回起點
        const time = sample.timestamp + (trim?.start ?? 0);
        drawTrack(ctx, scene, time, width, height);
        drawWidgets(ctx, scene, time, width, height);
        return canvas;
      },
    },
  });
  if (!conversion.utilizedTracks.some((track) => track.isVideoTrack())) throw new Error('video');

  let percent = 0;
  conversion.onProgress = (progress) => {
    const next = Math.floor(progress * 100);
    if (next > percent) send({ percent: percent = next });
  };
  await conversion.execute();
  send({ video: new Blob([output.target.buffer!], { type: 'video/mp4' }) });
}

self.onmessage = ({ data }: MessageEvent<ExportRequest>) => {
  render(data).catch((error) => {
    console.error(error);
    send({ failed: true, reason: String(error?.stack ?? error) });
  });
};
