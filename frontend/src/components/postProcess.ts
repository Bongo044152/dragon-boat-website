// 座標後處理，照 v1.5 模型說明的流程：丟掉飛掉的幀 → 曲線補短缺口 → 依速度平滑。
// 移植自團隊分析資料夾的 rescue.py、compare.py、smooth.py，只用座標，不碰瀏覽器 API。
// 一幀是 [p1x, p1y, p2x, p2y]（p1 握把端、p2 槳尖），null 代表沒有座標。

export type Point = number[] | null;

/** speed 是上傳時的快慢倍率。快放的幀間距大，原速的門檻不適用。 */
export function limits(speed: number) {
  return speed >= 4 ? { reject: false, gap: 3 }
    : speed > 1 ? { reject: false, gap: 4 }
    : { reject: true, gap: 8 };
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

const distance = (a: number[], b: number[], at: 0 | 2) => Math.hypot(a[at] - b[at], a[at + 1] - b[at + 1]);
const paddleLength = (p: number[]) => Math.hypot(p[2] - p[0], p[3] - p[1]);

// 最小平方多項式在 x = 0 的值（即常數項）
function fitAtZero(xs: number[], points: number[][], degree: number): number[] {
  const size = degree + 1;
  const matrix = Array.from({ length: size }, (_, row) => {
    const line = Array.from({ length: size }, (__, column) => xs.reduce((sum, x) => sum + x ** (row + column), 0));
    for (let c = 0; c < 4; c++) line.push(xs.reduce((sum, x, index) => sum + x ** row * points[index][c], 0));
    return line;
  });
  for (let pivot = 0; pivot < size; pivot++) {
    let best = pivot;
    for (let row = pivot + 1; row < size; row++) if (Math.abs(matrix[row][pivot]) > Math.abs(matrix[best][pivot])) best = row;
    [matrix[pivot], matrix[best]] = [matrix[best], matrix[pivot]];
    for (let row = 0; row < size; row++) {
      if (row === pivot) continue;
      const factor = matrix[row][pivot] / matrix[pivot][pivot];
      for (let column = pivot; column < size + 4; column++) matrix[row][column] -= factor * matrix[pivot][column];
    }
  }
  return [0, 1, 2, 3].map(c => matrix[0][size + c] / matrix[0][0]);
}

// 用前後各 3 個有座標的幀（6 幀內，不含自己）估這一幀該在哪
function expected(points: Point[], ok: boolean[], t: number) {
  const before: number[] = [];
  const after: number[] = [];
  for (let i = t - 1; i >= Math.max(0, t - 6) && before.length < 3; i--) if (ok[i]) before.push(i);
  for (let i = t + 1; i <= Math.min(points.length - 1, t + 6) && after.length < 3; i++) if (ok[i]) after.push(i);
  if (!before.length || !after.length) return null;
  const used = [...before, ...after];
  return fitAtZero(used.map(i => i - t), used.map(i => points[i]!), before.length >= 2 && after.length >= 2 ? 3 : 1);
}

/** 把偏離前後軌跡超過 10% 槳長的幀當成漏抓。回傳丟掉的幀號。最多丟兩成。 */
export function rejectOutliers(points: Point[], confidence?: number[], threshold = 0.1, most = 0.2): Set<number> {
  const count = points.length;
  const ok = points.map(point => point !== null);
  const deviation = (t: number, mask: boolean[]) => {
    if (!mask[t]) return 0;
    const fit = expected(points, mask, t);
    if (!fit) return 0;
    const point = points[t]!;
    return Math.max(distance(point, fit, 0), distance(point, fit, 2)) / Math.max(paddleLength(fit), 1);
  };
  const scores = points.map((_, t) => deviation(t, ok));
  const dropped = new Set<number>();
  while (dropped.size < most * count) {
    let worst = 0;
    for (let t = 1; t < count; t++) if (scores[t] > scores[worst]) worst = t;
    if (!(scores[worst] > threshold)) break;
    // 飛掉的常是連續 1～3 幀：找「丟掉後前後就順了」的最短一段，一樣短丟信心最低的
    const from = Math.max(0, worst - 6);
    const to = Math.min(count, worst + 7);
    let run = [worst];
    for (let size = 1; size <= 3; size++) {
      let bestScore = Infinity;
      let bestStart = -1;
      for (let start = Math.max(0, worst - 3); start <= Math.min(count - size, worst + 3); start++) {
        const members = Array.from({ length: size }, (_, i) => start + i);
        if (!members.every(i => ok[i])) continue;
        const mask = ok.slice();
        for (const i of members) mask[i] = false;
        let smooth = true;
        for (let t = from; t < to && smooth; t++) smooth = deviation(t, mask) <= threshold;
        if (!smooth) continue;
        const score = members.reduce((sum, i) => sum + (confidence?.[i] ?? 1), 0) / size;
        if (score < bestScore) { bestScore = score; bestStart = start; }
      }
      if (bestStart >= 0) { run = Array.from({ length: size }, (_, i) => bestStart + i); break; }
    }
    for (const i of run) { ok[i] = false; dropped.add(i); }
    for (let t = Math.max(0, run[0] - 6); t < Math.min(count, run[run.length - 1] + 7); t++) scores[t] = deviation(t, ok);
  }
  return dropped;
}

// 缺口邊 i 往外的每幀位移：取 6 幀內第 2 近的有座標幀
function slope(points: Point[], i: number, side: 1 | -1) {
  const found: number[] = [];
  for (let step = 1; step <= 6 && found.length < 2; step++) {
    const j = i + side * step;
    if (j >= 0 && j < points.length && points[j]) found.push(j);
  }
  if (!found.length) return null;
  const far = found[found.length - 1];
  return points[far]!.map((value, c) => (value - points[i]![c]) / (far - i));
}

/** 前後都有座標、長度在 maxGap 以內的缺口用三次 Hermite 曲線補，算不出斜率時用直線。 */
export function fillGaps(points: Point[], maxGap: number): Point[] {
  const out = points.slice();
  for (let start = 0; start < points.length; start++) {
    if (points[start]) continue;
    let end = start;
    while (end < points.length && !points[end]) end++;
    const size = end - start;
    if (size <= maxGap && start > 0 && end < points.length) {
      const a = points[start - 1]!;
      const b = points[end]!;
      const span = size + 1;
      const va = slope(points, start - 1, -1);
      const vb = slope(points, end, 1);
      for (let k = 1; k < span; k++) {
        const u = k / span;
        out[start + k - 1] = a.map((value, c) => !va || !vb ? (1 - u) * value + u * b[c]
          : (2 * u ** 3 - 3 * u ** 2 + 1) * value + (u ** 3 - 2 * u ** 2 + u) * va[c] * span
            + (3 * u ** 2 - 2 * u ** 3) * b[c] + (u ** 3 - u ** 2) * vb[c] * span);
      }
    }
    start = end;
  }
  return out;
}

// 依槳尖每幀移動占槳長的比例決定平滑窗：慢 11、中 7、快不平滑
function smoothingWindow(points: Point[], i: number) {
  const lengths = points.slice(Math.max(0, i - 2), i + 3).flatMap(p => p ? [paddleLength(p)] : []);
  const moves: number[] = [];
  for (let j = Math.max(0, i - 2); j < Math.min(points.length - 1, i + 2); j++) {
    const a = points[j];
    const b = points[j + 1];
    if (a && b) moves.push(distance(a, b, 2));
  }
  const speed = moves.length ? 100 * median(moves) / median(lengths) : NaN;
  return speed > 8 ? 1 : speed > 3 ? 7 : 11;
}

/** 二次多項式平滑，遇缺口切段。 */
export function smoothBySpeed(points: Point[]): Point[] {
  return points.map((point, i) => {
    if (!point) return null;
    const half = smoothingWindow(points, i) >> 1;
    if (!half) return point;
    let a = i;
    let b = i;
    while (a > Math.max(0, i - half) && points[a - 1]) a--;
    while (b < Math.min(points.length - 1, i + half) && points[b + 1]) b++;
    const xs = Array.from({ length: b - a + 1 }, (_, k) => a + k - i);
    return fitAtZero(xs, points.slice(a, b + 1) as number[][], Math.min(2, b - a));
  });
}
