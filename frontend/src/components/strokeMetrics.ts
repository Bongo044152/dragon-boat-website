import type { PaddleResult } from './ResultPlayer';

// 每槳統計。入水、出水的幾何定義同 paddlePhases.ts，但容許短暫漏抓，並濾掉靜止時在水線附近的抖動。
const maxGap = 0.4; // 秒，超過才視為追蹤中斷。回槳起點槳轉向鏡頭時常漏抓約 0.3 秒
const hysteresis = 0.03; // 穿線後離水線不到 3% 槳長就折返，不算事件
const minSweep = 0.3; // 一槳的槳頭水平行程至少 30% 槳長
const maxPeriods = 2.5; // 超過週期中位數 2.5 倍的是靜止漂移，不是一槳
const minRun = 3; // 連續不到 3 槳的零星動作（試划、擺槳）不列入

export type Stroke = {
  start: number; end: number;
  water: boolean; // false：沒有水平線，以槳頭往返分槳
  rate: number; drive: number; recovery: number; distance: number;
  entryAngle: number; exitAngle: number; // 與水平線夾角，0–90
  entryLean: number; exitLean: number; forward: number; backward: number; // 與鉛直線夾角，槳頭朝前為正
  driveMax: number; driveMean: number; recoveryMax: number; recoveryMean: number;
};

type Crossing = { entry: boolean; at: number; run: number };

export function strokeStats(result: PaddleResult, linePercent: number | null, bladePercent: number): Stroke[] {
  // 去掉漏抓的幀，之後的「位置」都是這個陣列的小數索引
  const rows = result.frames.filter(row => row.length === 5 && row.every(Number.isFinite)
    && (row[1] !== row[3] || row[2] !== row[4])) as [number, number, number, number, number][];
  if (rows.length < 5) return [];
  const water = linePercent !== null;
  const line = result.height * (linePercent ?? 0) / 100;
  const extension = bladePercent / (100 - bladePercent);
  const length = median(rows.map(row => Math.hypot(row[3] - row[1], row[4] - row[2])));
  const time = rows.map(row => row[0]);
  const root = rows.map(row => row[4] - line);
  const bottom = rows.map(row => Math.max(row[4], row[4] + (row[4] - row[2]) * extension) - line);
  const tip = rows.map(row => row[3] + (row[3] - row[1]) * extension);

  const runs = [0];
  for (let index = 1; index < rows.length; index++) runs.push(runs[index - 1] + (time[index] - time[index - 1] > maxGap ? 1 : 0));

  // 有水平線：入水到出水是拉槳
  const byWater = () => {
    const events: Crossing[] = [];
    for (let index = 1; index < rows.length; index++) {
      if (runs[index] !== runs[index - 1]) continue;
      const cross = (values: number[]) => index - 1 + values[index - 1] / (values[index - 1] - values[index]);
      if (root[index - 1] <= 0 && root[index] > 0) events.push({ entry: true, at: cross(root), run: runs[index] });
      if (bottom[index - 1] >= 0 && bottom[index] < 0) events.push({ entry: false, at: cross(bottom), run: runs[index] });
    }
    debounce(events, root, length);

    const findStrokes = () => {
      const found: [number, number, number][] = [];
      for (let index = 0; index + 2 < events.length; index++) {
        const [entry, exit, next] = events.slice(index, index + 3);
        if (!entry.entry || exit.entry || !next.entry || entry.run !== next.run) continue;
        const path = rows.slice(Math.floor(entry.at), Math.floor(next.at) + 1).map(row => row[3]);
        if (Math.max(...path) - Math.min(...path) > minSweep * length) found.push([entry.at, exit.at, next.at]);
      }
      return found;
    };
    const rough = findStrokes();
    if (!rough.length) return null;

    // 入水後槳頭先往後走，由離入水點最遠的位置判斷哪邊是前方。出水可能已在回槳途中，不能用出水位置
    const facing = median(rough.map(([entry, exit]) => tip.slice(Math.ceil(entry), Math.floor(exit) + 1)
      .map(value => value - at(tip, entry)).reduce((far, value) => Math.abs(value) > Math.abs(far) ? value : far, 0))) > 0 ? -1 : 1;
    const pulled = (entry: number, next: number) => facing * at(tip, entry)
      - Math.min(...tip.slice(Math.ceil(entry), Math.floor(next) + 1).map(value => facing * value)) >= minSweep * length;
    // 回槳途中槳頭晃過水線，之後沒有往後拉，不是新的一槳，併回前一槳
    for (let index = events.length - 3; index > 0; index--) {
      const [entry, exit, next] = events.slice(index, index + 3);
      if (!entry.entry || exit.entry || !next.entry || events[index - 1].run !== next.run) continue;
      // 前一個事件也是入水，表示槳葉還沒離水，只去掉這次入水、保留後面的出水
      if (!pulled(entry.at, next.at)) events.splice(index, events[index - 1].entry ? 1 : 2);
    }
    const candidates = findStrokes().filter(([entry, , next]) => pulled(entry, next));
    return { facing, candidates };
  };

  const found = water ? byWater() : byTurns(rows.map(row => [row[3] + (row[3] - row[1]) * extension, row[4] + (row[4] - row[2]) * extension]), runs, minSweep * length);
  if (!found?.candidates.length) return [];
  const { facing, candidates } = found;
  const lean = rows.map(row => Math.atan2(facing * (row[3] - row[1]), row[4] - row[2]) * 180 / Math.PI);
  const period = median(candidates.map(([entry, , next]) => at(time, next) - at(time, entry)));
  const step = median(time.slice(1).map((value, index) => value - time[index]));
  // 擬合窗隨槳週期縮放，高槳頻時才不會磨掉角速度峰值
  const half = Math.max(2, Math.min(5, Math.round(0.06 * period / step)));

  const strokes = candidates.flatMap(([entry, exit, next]): Stroke[] => {
    const first = Math.ceil(entry);
    const end = exit; // 拉槳到槳葉離開水線為止
    const pull: number[] = [];
    const back: number[] = [];
    for (let index = first; index <= Math.floor(next); index++) {
      const speed = slope(time, lean, index, half, step);
      if (speed === null) continue;
      if (index <= end) pull.push(-speed);
      if (index >= end) back.push(speed);
    }
    const [start, stop, following] = [at(time, entry), at(time, end), at(time, next)];
    if (!pull.length || !back.length || stop <= start || following <= stop || following - start > maxPeriods * period) return [];
    const [entryLean, exitLean, nextLean] = [at(lean, entry), at(lean, end), at(lean, next)];
    const leans = lean.slice(Math.floor(entry), Math.floor(next) + 2);
    return [{
      water, start, end: following,
      rate: 60 / (following - start), drive: (stop - start) * 1000, recovery: (following - stop) * 1000,
      distance: facing * (at(tip, entry) - at(tip, end)) / (length * (1 + extension)) * 100,
      entryLean, exitLean, entryAngle: Math.abs(90 - Math.abs(entryLean)), exitAngle: Math.abs(90 - Math.abs(exitLean)),
      forward: Math.max(...leans), backward: Math.min(...leans),
      driveMax: Math.max(...pull), driveMean: (entryLean - exitLean) / (stop - start),
      recoveryMax: Math.max(...back), recoveryMean: (nextLean - exitLean) / (following - stop),
    }];
  });

  // 空檔超過一個週期就分段，太短的段落捨棄
  const groups: Stroke[][] = [];
  for (const stroke of strokes) {
    const group = groups.at(-1);
    if (group && stroke.start - group.at(-1)!.end <= period) group.push(stroke);
    else groups.push([stroke]);
  }
  return groups.filter(group => group.length >= minRun).flat();
}

/** 沒有水平線：槳頭從最前方划到最後方是拉槳，收回最前方是回槳 */
function byTurns(tips: number[][], runs: number[], sweep: number) {
  // 槳頭在低處時移動的方向就是後方
  const middle = tips.reduce((sum, tip) => sum + tip[1], 0) / tips.length;
  const back = Math.sign(tips.slice(1).reduce((sum, tip, index) =>
    runs[index + 1] === runs[index] ? sum + (tip[1] - middle) * (tip[0] - tips[index][0]) : sum, 0));
  if (!back) return null;
  const facing = -back;
  const value = tips.map(tip => facing * tip[0]); // 越大越前面
  const turns: { at: number; front: boolean }[] = [];
  let seeking: 'front' | 'rear' | null = null;
  let high = 0;
  let low = 0;
  for (let index = 1; index < value.length; index++) {
    if (runs[index] !== runs[index - 1]) { seeking = null; high = low = index; continue; }
    if (value[index] > value[high]) high = index;
    if (value[index] < value[low]) low = index;
    // 反向超過一段距離，才確定剛才那一點是折返點
    if (seeking !== 'rear' && value[high] - value[index] > sweep) {
      turns.push({ at: high, front: true });
      seeking = 'rear';
      low = index;
    } else if (seeking !== 'front' && value[index] - value[low] > sweep) {
      turns.push({ at: low, front: false });
      seeking = 'front';
      high = index;
    }
  }
  const candidates: [number, number, number][] = [];
  for (let index = 0; index + 2 < turns.length; index++) {
    const [start, stop, next] = turns.slice(index, index + 3);
    if (start.front && !stop.front && next.front && runs[start.at] === runs[next.at]) candidates.push([start.at, stop.at, next.at]);
  }
  return { facing, candidates };
}

// 反覆移除離水線最淺的來回穿越
function debounce(events: Crossing[], root: number[], length: number) {
  const depth = (left: Crossing, right: Crossing) => {
    if (left.run !== right.run) return Infinity;
    let deepest = 0;
    for (let index = Math.floor(left.at); index <= Math.min(root.length - 1, Math.floor(right.at) + 1); index++) {
      deepest = Math.max(deepest, Math.abs(root[index]));
    }
    return deepest / length;
  };
  const depths = events.slice(1).map((event, index) => depth(events[index], event));
  while (depths.length) {
    let shallow = 0;
    depths.forEach((value, index) => { if (value < depths[shallow]) shallow = index; });
    if (depths[shallow] >= hysteresis) return;
    events.splice(shallow, 2);
    depths.splice(Math.max(0, shallow - 1), shallow ? 3 : 2);
    if (shallow > 0 && shallow < events.length) depths.splice(shallow - 1, 0, depth(events[shallow - 1], events[shallow]));
  }
}

// 局部二次擬合在中心點的斜率
function slope(time: number[], values: number[], center: number, half: number, step: number) {
  if (center < half || center + half >= values.length || time[center + half] - time[center - half] > (2 * half + 0.5) * step) return null; // 窗內有漏抓就不算
  const s = [0, 0, 0, 0, 0];
  const v = [0, 0, 0];
  for (let index = center - half; index <= center + half; index++) {
    const t = time[index] - time[center];
    for (let power = 0; power < 5; power++) s[power] += t ** power;
    for (let power = 0; power < 3; power++) v[power] += values[index] * t ** power;
  }
  const determinant = (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number) =>
    a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  return determinant(s[0], v[0], s[2], s[1], v[1], s[3], s[2], v[2], s[4])
    / determinant(s[0], s[1], s[2], s[1], s[2], s[3], s[2], s[3], s[4]);
}

function at(values: number[], position: number) {
  const index = Math.min(values.length - 1, Math.floor(position));
  const next = Math.min(values.length - 1, index + 1);
  return values[index] + (values[next] - values[index]) * (position - index);
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function meanDeviation(values: number[]) {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const spread = values.reduce((sum, value) => sum + (value - mean) ** 2, 0);
  return { mean, deviation: values.length > 1 ? Math.sqrt(spread / (values.length - 1)) : null };
}

export function strokesCsv(strokes: Stroke[]) {
  const [first, last] = strokes[0]?.water === false ? ['拉槳開始', '拉槳結束'] : ['入水', '出水'];
  const header = ['槳數', '開始時間(秒)', '分:秒', '槳頻(槳/分)', '拉槳時間(毫秒)', '回槳時間(毫秒)', '划槳距離',
    `${first}角度(與水平)`, `${last}角度(與水平)`, `${first}角度(與鉛直)`,
    `${last}角度(與鉛直)`, '向前最大角度(與鉛直)', '向後最大角度(與鉛直)',
    '拉槳最大角速度(度/秒)', '拉槳平均角速度(度/秒)', '拉槳角速度差(度/秒)',
    '回槳最大角速度(度/秒)', '回槳平均角速度(度/秒)', '回槳角速度差(度/秒)'];
  const rows = strokes.map((s, index) => [index + 1, s.start.toFixed(2), clock(s.start), s.rate.toFixed(1), s.drive.toFixed(0),
    s.recovery.toFixed(0), 'N/A', ...[s.entryAngle, s.exitAngle, s.entryLean, s.exitLean, s.forward, s.backward,
      s.driveMax, s.driveMean, s.driveMax - s.driveMean, s.recoveryMax, s.recoveryMean, s.recoveryMax - s.recoveryMean]
      .map(value => value.toFixed(1))]);
  // BOM 讓 Excel 直接開啟時中文不會亂碼
  return new Blob(['\ufeff' + [header, ...rows].map(row => row.join(',')).join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
}

export function clock(seconds: number) {
  const tenths = Math.round(seconds * 10);
  return `${Math.floor(tenths / 600)}:${(tenths % 600 / 10).toFixed(1).padStart(4, '0')}`;
}

/** 水平線的初始高度（%）：槳頭每次划到最後方時的高度中位數。看不出往返時回傳 null */
export function initialLine(result: PaddleResult, bladePercent: number): number | null {
  const extension = bladePercent / (100 - bladePercent);
  const rows = result.frames.filter(row => row.length === 5 && row.every(Number.isFinite)
    && (row[1] !== row[3] || row[2] !== row[4])) as [number, number, number, number, number][];
  if (rows.length < 5) return null;
  const tips = rows.map(row => [row[3] + (row[3] - row[1]) * extension, row[4] + (row[4] - row[2]) * extension]);
  const sweep = minSweep * median(rows.map(row => Math.hypot(row[3] - row[1], row[4] - row[2])));
  // 槳頭在低處（水裡）移動的方向就是後方
  const middle = tips.reduce((sum, tip) => sum + tip[1], 0) / tips.length;
  const back = Math.sign(tips.slice(1).reduce((sum, tip, index) => sum + (tip[1] - middle) * (tip[0] - tips[index][0]), 0));
  if (!back) return null;
  // 往後走到底、再往前超過一段距離，才算一次「最後方」
  const heights: number[] = [];
  let rear = tips[0];
  let front = tips[0];
  let pulling = true;
  for (const tip of tips) {
    if (pulling) {
      if (back * (tip[0] - rear[0]) > 0) rear = tip;
      else if (back * (rear[0] - tip[0]) > sweep) { heights.push(rear[1]); front = tip; pulling = false; }
    } else if (back * (front[0] - tip[0]) > 0) front = tip;
    else if (back * (tip[0] - front[0]) > sweep) { rear = tip; pulling = true; }
  }
  return heights.length ? Math.round(Math.max(0, Math.min(100, median(heights) / result.height * 100)) * 10) / 10 : null;
}

/** 沒有水平線時沒有入水、出水，角度改用拉槳的起訖稱呼 */
export function angleName(key: string, water: boolean) {
  if (water) return null;
  return key === 'entry' ? '拉槳開始角度' : key === 'exit' ? '拉槳結束角度' : null;
}
