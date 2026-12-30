import { fillGaps, limits, rejectOutliers, smoothBySpeed, type Point } from './postProcess';
import type { Frame, PaddleResult } from './ResultPlayer';

// 所有畫面、統計與匯出共用的軌跡。從模型原始座標算起：丟掉飛掉的幀、補短缺口，再視設定平滑。
// speed 是上傳時的快慢倍率。
export function trackResult(source: PaddleResult, smoothing: boolean, speed = 1, fill = true): PaddleResult {
  // 沒有原始座標的舊結果只能拿伺服器平滑過的，不能再平滑一次
  const raw = source.raw_frames;
  const input = raw ?? source.frames;
  const { reject, gap } = limits(speed);
  let points: Point[] = input.map(row => row.length === 5 ? row.slice(1) : null);
  if (reject) {
    const dropped = rejectOutliers(points, source.confidence);
    points = points.map((point, index) => dropped.has(index) ? null : point);
  }
  const complete = fill ? fillGaps(points, gap) : points;
  const shown = smoothing && raw ? smoothBySpeed(complete) : complete;
  const round = (value: number) => Math.round(value * 100) / 100;
  const filled = new Set<number>();
  // 兩種曲線打架：平滑把補出來的點拉離補缺口曲線超過槳長 10%
  let conflicts = 0;
  const frames = input.map((row, index): Frame => {
    const point = shown[index];
    if (!point) return [row[0]];
    if (!points[index]) {
      filled.add(index);
      const curve = complete[index]!;
      const limit = 0.1 * Math.hypot(curve[2] - curve[0], curve[3] - curve[1]);
      if ([0, 2].some(at => Math.hypot(point[at] - curve[at], point[at + 1] - curve[at + 1]) > limit)) conflicts++;
    }
    return [row[0], round(point[0]), round(point[1]), round(point[2]), round(point[3])];
  });
  return { ...source, frames, filled, conflicts };
}
