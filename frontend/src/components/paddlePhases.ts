import type { PaddleResult } from './ResultPlayer';

type Crossing = { type: 'entry' | 'exit'; time: number; angle: number };
type Sample = { time: number; tip: number; top: number; bottom: number; dx: number; dy: number };

export function paddlePhases(result: PaddleResult, linePercent: number, bladePercent: number) {
  const line = result.height * linePercent / 100;
  let tipCrossed = false;
  let interrupted = false;
  const events: (Crossing & { start: Crossing | null })[] = [];
  let previous: Sample | null = null;
  let last: Crossing | null = null;
  for (const row of result.frames) {
    const [time] = row;
    const valid = row.length === 5 && row.every(Number.isFinite) && (row[1] !== row[3] || row[2] !== row[4]);
    if (!valid || (previous && time - previous.time > 0.25)) {
      previous = last = null;
      interrupted = true;
      if (!valid) continue;
    }
    const dx = row[3] - row[1];
    const dy = row[4] - row[2];
    const tip = row[4] - line;
    const root = tip - dy * bladePercent / 100;
    const top = Math.min(root, tip);
    const bottom = Math.max(root, tip);
    const sample = { time, tip, top, bottom, dx, dy };
    if (previous) {
      if ((previous.tip > 0) !== (tip > 0)) tipCrossed = true;
      const entering = previous.top <= 0 && top > 0;
      const exiting = previous.bottom >= 0 && bottom < 0;
      if (entering || exiting) {
        const before = entering ? previous.top : previous.bottom;
        const after = entering ? top : bottom;
        const fraction = before / (before - after);
        const x = previous.dx + fraction * (dx - previous.dx);
        const y = previous.dy + fraction * (dy - previous.dy);
        const event: Crossing = {
          type: entering ? 'entry' : 'exit',
          time: previous.time + fraction * (time - previous.time),
          angle: paddleAngle(x, y),
        };
        events.push({ ...event, start: last?.type === event.type ? null : last });
        last = event;
      }
    }
    previous = sample;
  }
  return { events, tipCrossed, interrupted };
}

export function paddleAngle(dx: number, dy: number) {
  return Math.atan2(Math.abs(dy), Math.abs(dx)) * 180 / Math.PI;
}
