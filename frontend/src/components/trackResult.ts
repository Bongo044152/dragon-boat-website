import type { Frame, PaddleResult } from './ResultPlayer';

// 補線上限。測試影片中，符合這兩個條件的缺口用直線內插，慢放影片的誤差多在 3% 槳長內
const maxMissing = 5; // 幀
const maxTravel = 0.2; // 缺口兩側任一端點移動超過正常槳長的 20% 就不補

// 所有畫面、統計與匯出共用的軌跡：選平滑或原始座標，再補上短缺口
export function trackResult(source: PaddleResult, smoothing: boolean): PaddleResult {
  const frames: Frame[] = [...(smoothing ? source.frames : source.raw_frames ?? source.frames)];
  const filled = new Set<number>();
  // 用整支影片的槳長中位數。回槳起點槳轉向鏡頭會變短，用當下的長度會漏補
  const lengths = frames.flatMap(row => row.length === 5 ? [Math.hypot(row[3] - row[1], row[4] - row[2])] : []).sort((a, b) => a - b);
  const travelLimit = maxTravel * (lengths[lengths.length >> 1] ?? 0);
  let previous = -1;
  for (let index = 0; index < frames.length; index++) {
    const right = frames[index];
    if (right.length !== 5) continue;
    const left = frames[previous];
    const missing = index - previous - 1;
    if (left?.length === 5 && missing > 0 && missing <= maxMissing) {
      const travel = Math.max(Math.hypot(right[1] - left[1], right[2] - left[2]), Math.hypot(right[3] - left[3], right[4] - left[4]));
      if (travel <= travelLimit) {
        for (let gap = previous + 1; gap < index; gap++) {
          const time = frames[gap][0];
          const ratio = (time - left[0]) / (right[0] - left[0]);
          const mix = (column: 1 | 2 | 3 | 4) => Math.round((left[column] + (right[column] - left[column]) * ratio) * 100) / 100;
          frames[gap] = [time, mix(1), mix(2), mix(3), mix(4)];
          filled.add(gap);
        }
      }
    }
    previous = index;
  }
  return { ...source, frames, filled };
}
