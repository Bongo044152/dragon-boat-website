import type { PaddleResult } from './ResultPlayer';

function frameIndex(frames: PaddleResult['frames'], time: number) {
  let start = 0;
  let end = frames.length;
  while (start < end) {
    const middle = Math.floor((start + end) / 2);
    if (frames[middle][0] <= time + 0.0001) start = middle + 1;
    else end = middle;
  }
  return start - 1;
}

export function drawTrail(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, result: PaddleResult, time: number, frames: number,
  x: (point: number) => number, y: (point: number) => number, unit: number,
) {
  const latest = frameIndex(result.frames, time);
  const last = result.frames[latest];
  if (!last || last.length !== 5) return;
  ctx.lineWidth = 2 * unit;
  ctx.lineCap = 'round';
  for (let index = latest; index >= 0 && latest - index < frames; index--) {
    const row = result.frames[index];
    if (row.length !== 5) break;
    ctx.strokeStyle = `rgba(255, 240, 45, ${1 - (latest - index) / frames})`;
    ctx.beginPath();
    ctx.moveTo(x(row[1]), y(row[2]));
    ctx.lineTo(x(row[3]), y(row[4]));
    ctx.stroke();
  }
  for (const [horizontal, vertical, color] of [[last[1], last[2], '#ff4c4c'], [last[3], last[4], '#5fa8ff']] as const) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x(horizontal), y(vertical), 4 * unit, 0, 2 * Math.PI);
    ctx.fill();
  }
  return last;
}
