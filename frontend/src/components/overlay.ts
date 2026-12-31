// 影片上的所有內容都在這裡畫。播放、匯出預覽與匯出共用，確保看到什麼就匯出什麼。
// 尺寸一律以影片寬度換算（寬 960 為 1 單位），和螢幕大小無關。
import { estimatePaddleTip, paddleAngle } from './paddlePhases';
import type { PaddleResult } from './ResultPlayer';
import { angleName, clock, meanDeviation, type Stroke } from './strokeMetrics';

export type Corner = 'tl' | 'tr' | 'bl' | 'br';
export type WidgetKind = 'data' | 'phase' | 'average' | 'stopwatch' | 'logo';
export type Widget = {
  on: boolean; corner: Corner; size: number; background: string; opacity: number; color: string;
  dx: number; dy: number; // 從角落往內移的距離，佔影片寬／高的百分比（拖曳微調）
  fields: string[];
};
// 整支槳線條、槳尖軌跡、扇形、握把與槳尖兩條軌跡、槳葉彗星尾
export const trailShapes = ['lines', 'tip', 'fan', 'both', 'comet'] as const;
export const isTrack = (shape: TrailShape) => shape === 'tip' || shape === 'both';
export type TrailShape = typeof trailShapes[number];

export type OverlayStyle = {
  widgets: Record<WidgetKind, Widget>;
  trailMode: 'phase' | 'frames';
  trailFade: boolean; // 越舊的槳影越淡
  trailShape: TrailShape;
  handle: string; tip: string; // 握把端、槳尖端的圓點與軌跡顏色
  // 軌跡類樣式的槳身顏色另外記，預設不顯示
  trackAbove: string;
  trackSubmerged: string;
  trail: string; above: string; submerged: string; waterline: string;
};
export type Scene = {
  result: PaddleResult; strokes: Stroke[]; style: OverlayStyle;
  line: number | null; // 水平線高度百分比；null 代表隱藏
  level: number; // 水平線高度，隱藏時仍用來判斷槳葉狀態
  blade: number; frames: number; logo: ImageBitmap | null;
};
export type Box = { kind: WidgetKind; x: number; y: number; width: number; height: number };
export type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export const widgetNames: Record<WidgetKind, string> = { data: '本槳數據', phase: '划槳階段', average: '平均值', stopwatch: '碼錶', logo: 'Logo' };
export const cornerNames: Record<Corner, string> = { tl: '左上', tr: '右上', bl: '左下', br: '右下' };

export const dataFields: Record<string, string> = {
  time: '時間', stroke: '槳數', rate: '槳頻', drive: '拉槳時間', recovery: '回槳時間', distance: '划槳距離',
  entry: '入水角度', exit: '出水角度', forward: '向前最大', backward: '向後最大', angle: '即時角度',
  speed: '即時角速度', state: '槳葉狀態', driveMax: '拉槳最大角速度', driveMean: '拉槳平均角速度',
  recoveryMax: '回槳最大角速度', recoveryMean: '回槳平均角速度',
};
export const averageFields = ['rate', 'drive', 'recovery', 'distance', 'entry', 'exit', 'forward', 'backward',
  'driveMax', 'driveMean', 'recoveryMax', 'recoveryMean'];

const widget = (on: boolean, corner: Corner, fields: string[] = []): Widget =>
  ({ on, corner, size: 1, background: '#06131f', opacity: 0.75, color: '#ffffff', dx: 0, dy: 0, fields });

export const defaultStyle: OverlayStyle = {
  widgets: {
    data: widget(true, 'tl', ['stroke', 'rate', 'entry', 'exit', 'angle', 'distance']),
    phase: widget(true, 'tr'),
    average: widget(false, 'bl', ['rate', 'drive', 'recovery', 'distance']),
    stopwatch: widget(false, 'bl'),
    logo: { ...widget(false, 'br'), background: '#ffffff', opacity: 0.9 }, // 內建 logo 是黑字，要淺色底
  },
  trailMode: 'frames', trailFade: true, trailShape: 'lines', handle: '#ff4c4c', tip: '#5fa8ff', trackAbove: 'transparent', trackSubmerged: 'transparent',
  trail: '#fff02d', above: '#ffb45c', submerged: '#36e0db', waterline: '#78f2da',
};

export const corners: Corner[] = ['tl', 'tr', 'bl', 'br'];
export const offsetRange = [-1.2, 30] as const; // 拖曳微調的範圍（%）；負值是比預設邊距更靠邊

// 移到另一個角落；那裡已經有顯示中的小工具就互換。換角落後回到預設邊距
export function moveWidget(widgets: OverlayStyle['widgets'], kind: WidgetKind, corner: Corner): OverlayStyle['widgets'] {
  const from = widgets[kind].corner;
  if (from === corner) return widgets;
  const next = { ...widgets };
  for (const other of Object.keys(next) as WidgetKind[]) {
    if (other !== kind && next[other].on && next[other].corner === corner) next[other] = { ...next[other], corner: from, dx: 0, dy: 0 };
  }
  next[kind] = { ...next[kind], corner, dx: 0, dy: 0 };
  return next;
}

/** 開啟小工具；原本的角落被佔用就換到空的角落。四角都滿了回傳 null */
export function showWidget(widgets: OverlayStyle['widgets'], kind: WidgetKind): OverlayStyle['widgets'] | null {
  const taken = new Set(Object.entries(widgets).filter(([other, item]) => other !== kind && item.on).map(([, item]) => item.corner));
  const item = widgets[kind];
  const corner = taken.has(item.corner) ? corners.find(free => !taken.has(free)) : item.corner;
  if (!corner) return null;
  return { ...widgets, [kind]: { ...item, on: true, corner, ...(corner === item.corner ? {} : { dx: 0, dy: 0 }) } };
}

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

function strokeAt(strokes: Stroke[], time: number) {
  let index = -1;
  while (index + 1 < strokes.length && strokes[index + 1].start <= time + 0.0001) index++;
  const stroke = strokes[index];
  // 最後一槳結束或分段空檔之後，就不算在任何一槳裡
  return stroke && time <= stroke.end + 0.0001 ? { index, stroke, driveEnd: stroke.start + stroke.drive / 1000 } : null;
}

const dot = (ctx: Context, x: number, y: number, radius: number, color: string) => {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
};

/** 水平線、槳影與目前的槳身。原點是影片左上角 */
export function drawTrack(ctx: Context, scene: Scene, time: number, width: number, height: number) {
  const { result, style, line } = scene;
  const unit = width / 960;
  const x = (point: number) => point * width / result.width;
  const y = (point: number) => point * height / result.height;
  ctx.save();
  if (line !== null) {
    ctx.strokeStyle = style.waterline;
    ctx.lineWidth = 2 * unit;
    ctx.setLineDash([8 * unit, 5 * unit]);
    ctx.beginPath();
    ctx.moveTo(0, height * line / 100);
    ctx.lineTo(width, height * line / 100);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  const now = frameIndex(result.frames, time);
  // 這一幀沒抓到就沿用最近抓到的，免得槳影和槳身整個閃掉
  let latest = now;
  while (latest >= 0 && result.frames[latest].length !== 5 && time - result.frames[latest][0] < holdSeconds) latest--;
  const last = result.frames[latest];
  if (last?.length === 5) {
    drawTrail(ctx, scene, latest, x, y, unit);
    const tip = estimatePaddleTip(last, scene.blade);
    const [above, submerged] = isTrack(style.trailShape) ? [style.trackAbove, style.trackSubmerged] : [style.above, style.submerged];
    if (above !== 'transparent' || (line !== null && submerged !== 'transparent')) {
      const shaft = new Path2D();
      shaft.moveTo(x(last[1]), y(last[2]));
      shaft.lineTo(x(tip.x), y(tip.y));
      ctx.lineWidth = 5 * unit;
      ctx.lineCap = 'butt';
      // 水面上下分開裁切，各畫各的顏色
      const water = line === null ? height : height * line / 100;
      for (const [top, bottom, color] of [[0, water, above], [water, height, submerged]] as const) {
        ctx.save();
        if (line !== null) {
          ctx.beginPath();
          ctx.rect(0, top, width, bottom - top);
          ctx.clip();
        }
        ctx.strokeStyle = color;
        ctx.stroke(shaft);
        ctx.restore();
        if (line === null) break;
      }
    }
    dot(ctx, x(last[1]), y(last[2]), 4 * unit, style.handle);
    dot(ctx, x(last[3]), y(last[4]), 4 * unit, style.tip);
    if (scene.blade > 0 && style.tip !== 'transparent') dot(ctx, x(tip.x), y(tip.y), 4 * unit, '#8fffe1');
  }
  ctx.restore();
}

const holdSeconds = 0.5; // 這一幀漏抓時，沿用多久以內最近一次的位置

type Read = (value: number) => number;

// 最近 N 幀的槳身各畫一條線，越舊越淡；漏抓的幀跳過，不從那裡截斷
function drawTrail(ctx: Context, scene: Scene, latest: number, x: Read, y: Read, unit: number) {
  const { frames } = scene.result;
  const time = frames[latest][0];
  const current = scene.style.trailMode === 'phase' ? strokeAt(scene.strokes, time) : null;
  // 分階段時從這次拉槳／回槳的起點累積
  const since = current ? (time < current.driveEnd ? current.stroke.start : current.driveEnd) : null;
  const limit = since === null ? scene.frames : 250;
  let first = latest;
  while (first > 0 && latest - first + 1 < limit && !(since !== null && frames[first - 1][0] < since - 0.0001)) first--;
  // 漏抓的幀跳過，前後兩幀直接相連
  const rows: number[][] = [];
  for (let index = first; index <= latest; index++) {
    const row = frames[index];
    if (row.length === 5) rows.push([x(row[1]), y(row[2]), x(row[3]), y(row[4]), index]);
  }
  const { trail, trailShape: shape, trailFade } = scene.style;
  // 彗星尾填靠槳尖的這一段
  const part = 0.28;
  // 0–1，越新越接近 1
  const age = (row: number[]) => 1 - (latest - row[4]) / (latest - first + 1);
  const alpha = (row: number[]) => trailFade ? age(row) : 1;
  const stroke = (color: string, width: number, x1: number, y1: number, x2: number, y2: number) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width * unit;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };
  const area = (...points: number[]) => {
    ctx.fillStyle = trail;
    ctx.beginPath();
    ctx.moveTo(points[0], points[1]);
    for (let at = 2; at < points.length; at += 2) ctx.lineTo(points[at], points[at + 1]);
    ctx.closePath();
    ctx.fill();
  };
  ctx.lineCap = 'round';
  rows.forEach((row, index) => {
    const [gx, gy, tx, ty] = row;
    if (shape === 'lines') {
      ctx.globalAlpha = alpha(row);
      stroke(trail, 2, gx, gy, tx, ty);
      return;
    }
    const before = rows[index - 1];
    if (!before) return;
    const [bgx, bgy, btx, bty] = before;
    if (shape === 'tip') {
      ctx.globalAlpha = alpha(row);
      stroke(trail, 2 + 5 * age(row), btx, bty, tx, ty);
    } else if (shape === 'both') {
      ctx.globalAlpha = alpha(row);
      stroke(scene.style.handle, 3, bgx, bgy, gx, gy);
      stroke(scene.style.tip, 3, btx, bty, tx, ty);
    } else if (shape === 'fan') {
      ctx.globalAlpha = 0.55 * alpha(row);
      area(bgx, bgy, gx, gy, tx, ty, btx, bty);
    } else {
      // 彗星尾：只填靠槳尖的那一段，外緣描白
      ctx.globalAlpha = 0.85 * alpha(row);
      area(btx + (bgx - btx) * part, bty + (bgy - bty) * part, tx + (gx - tx) * part, ty + (gy - ty) * part, tx, ty, btx, bty);
      ctx.globalAlpha = alpha(row);
      if (trail !== 'transparent') stroke('#ffffff', 2, btx, bty, tx, ty);
    }
  });
  ctx.globalAlpha = 1;
}

const degrees = (value: number) => `${value.toFixed(1)}°`;

// 划到哪填到哪：還沒發生的數值顯示「—」；整槳結束才知道的槳頻與回槳角速度沿用上一槳
function values(scene: Scene, time: number): Record<string, string> {
  const current = strokeAt(scene.strokes, time);
  const previous = scene.strokes.filter(stroke => stroke.end <= time + 0.0001).at(-1);
  const out: Record<string, string> = { time: clock(time), distance: 'N/A' }; // 沒有比例尺
  if (current) {
    const { stroke, index, driveEnd } = current;
    out.stroke = `${index + 1}`;
    out.entry = degrees(stroke.entryAngle);
    out.forward = degrees(stroke.forward);
    out.drive = `${Math.round((Math.min(time, driveEnd) - stroke.start) * 1000)} 毫秒`;
    if (time >= driveEnd) {
      out.recovery = `${Math.round((time - driveEnd) * 1000)} 毫秒`;
      out.exit = degrees(stroke.exitAngle);
      out.backward = degrees(-stroke.backward);
      out.driveMax = `${stroke.driveMax.toFixed(0)}°/秒`;
      out.driveMean = `${stroke.driveMean.toFixed(0)}°/秒`;
    }
  }
  if (previous) {
    out.rate = `${previous.rate.toFixed(1)} 槳/分`;
    out.recoveryMax = `${previous.recoveryMax.toFixed(0)}°/秒`;
    out.recoveryMean = `${previous.recoveryMean.toFixed(0)}°/秒`;
  }
  const { frames } = scene.result;
  const latest = frameIndex(frames, time);
  const row = frames[latest];
  if (row?.length === 5) {
    const angle = paddleAngle(row[3] - row[1], row[4] - row[2]);
    out.angle = degrees(angle);
    const before = frames[latest - 2];
    const after = frames[latest + 2];
    if (before?.length === 5 && after?.length === 5 && after[0] > before[0]) {
      const lean = (r: typeof row) => Math.atan2(r[3] - r[1], r[4] - r[2]) * 180 / Math.PI;
      const turned = ((lean(after) - lean(before) + 540) % 360) - 180;
      out.speed = `${Math.abs(turned / (after[0] - before[0])).toFixed(0)}°/秒`;
    }
    const water = scene.result.height * scene.level / 100;
    const tip = estimatePaddleTip(row, scene.blade).y;
    // 整支槳身對水平線：兩端都在下方才是完全沒入
    if (scene.line !== null) out.state = Math.min(row[2], tip) > water ? '完全沒入' : Math.max(row[2], tip) < water ? '完全離水' : '部分沒入';
  }
  return out;
}

function averages(scene: Scene, time: number): Record<string, string> {
  const done = scene.strokes.filter(stroke => stroke.end <= time + 0.0001);
  if (!done.length) return {};
  const mean = (read: (stroke: Stroke) => number, digits: number, unit: string) =>
    `${meanDeviation(done.map(read)).mean.toFixed(digits)}${unit}`;
  return {
    rate: mean(s => s.rate, 1, ' 槳/分'), drive: mean(s => s.drive, 0, ' 毫秒'), recovery: mean(s => s.recovery, 0, ' 毫秒'),
    distance: 'N/A', entry: mean(s => s.entryAngle, 1, '°'), exit: mean(s => s.exitAngle, 1, '°'),
    forward: mean(s => s.forward, 1, '°'), backward: mean(s => -s.backward, 1, '°'),
    driveMax: mean(s => s.driveMax, 0, '°/秒'), driveMean: mean(s => s.driveMean, 0, '°/秒'),
    recoveryMax: mean(s => s.recoveryMax, 0, '°/秒'), recoveryMean: mean(s => s.recoveryMean, 0, '°/秒'),
  };
}

// 主畫面與匯出 worker 都拿得到的系統字型，預覽和匯出才會一樣
const font = (size: number, weight = 600) => `${weight} ${size}px "Microsoft JhengHei", "PingFang TC", "Noto Sans TC", sans-serif`;

/** 四角小工具。回傳各自的範圍，供拖曳判斷 */
export function drawWidgets(ctx: Context, scene: Scene, time: number, width: number, height: number): Box[] {
  const boxes: Box[] = [];
  const current = strokeAt(scene.strokes, time);
  const live = values(scene, time);
  const mean = averages(scene, time);
  for (const [kind, item] of Object.entries(scene.style.widgets) as [WidgetKind, Widget][]) {
    if (!item.on) continue;
    const size = 16 * width / 960 * item.size;
    const pad = size * 0.7;
    const names = kind === 'data' ? dataFields
      : { ...dataFields, entry: '入水角度', exit: '出水角度' };
    let stopwatchText = '';
    const rows: string[][] = (kind === 'data' || kind === 'average' ? item.fields : []).map(field => [
      angleName(field, scene.line !== null) ?? names[field],
      (kind === 'data' ? live : mean)[field] ?? '—',
    ]);
    if (kind === 'stopwatch') {
      // 碼錶就是影片時間，不用按開始；匯出和拖曳時間軸都跟著走
      const done = scene.strokes.filter(stroke => stroke.end <= time + 0.02);
      // 兩列固定都在，沒資料顯示 —，框的大小才不會中途改變
      rows.push(['完整槳', done.length ? `${done.length}` : '—'],
        ['平均槳頻', done.length ? `${meanDeviation(done.map(stroke => stroke.rate)).mean.toFixed(1)} 槳/分` : '—']);
      stopwatchText = `${time.toFixed(2)} 秒`;
    }
    const title = kind === 'stopwatch' ? stopwatchText : kind === 'average' ? '平均值'
      : kind === 'phase' ? (current ? (time < current.driveEnd ? '拉槳階段' : '回槳階段') : '未划槳')
      : kind === 'logo' && !scene.logo ? 'SSTC' : '';
    ctx.save();
    ctx.textBaseline = 'middle';
    const titleSize = kind === 'phase' || kind === 'logo' ? size * 1.5 : kind === 'stopwatch' ? size * 2 : size;
    ctx.font = font(titleSize, 700);
    let inner = title ? ctx.measureText(kind === 'stopwatch' ? '888.88 秒' : title).width : 0;
    ctx.font = font(size);
    // 數值欄用固定寬度，數字變化時框不會跳動
    const labels = Math.max(0, ...rows.map(([label]) => ctx.measureText(label).width));
    const figures = rows.length ? ctx.measureText('8888.8° 槳/分').width : 0;
    inner = Math.max(inner, rows.length ? labels + size + figures : 0);
    let innerHeight = (title ? titleSize * 1.4 : 0) + rows.length * size * 1.45;
    const logo = kind === 'logo' ? scene.logo : null;
    if (logo) {
      inner = 200 * width / 960 * item.size;
      innerHeight = inner * logo.height / logo.width;
    }
    if (!inner || !innerHeight) { ctx.restore(); continue; }
    const boxWidth = inner + pad * 2;
    const boxHeight = innerHeight + pad * 2;
    const margin = 12 * width / 960;
    const left = item.corner.endsWith('l') ? margin + width * item.dx / 100 : width - margin - boxWidth - width * item.dx / 100;
    const top = item.corner.startsWith('t') ? margin + height * item.dy / 100 : height - margin - boxHeight - height * item.dy / 100;
    ctx.globalAlpha = item.opacity;
    ctx.fillStyle = item.background;
    ctx.beginPath();
    ctx.roundRect(left, top, boxWidth, boxHeight, size * 0.45);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = item.color;
    if (logo) ctx.drawImage(logo, left + pad, top + pad, inner, innerHeight);
    let row = top + pad;
    if (title) {
      ctx.font = font(titleSize, 700);
      ctx.fillText(title, left + pad, row + titleSize * 0.7);
      row += titleSize * 1.4;
    }
    ctx.font = font(size);
    for (const [label, value] of rows) {
      ctx.globalAlpha = 0.75;
      ctx.textAlign = 'left';
      ctx.fillText(label, left + pad, row + size * 0.72);
      ctx.globalAlpha = 1;
      ctx.textAlign = 'right';
      ctx.fillText(value, left + boxWidth - pad, row + size * 0.72);
      row += size * 1.45;
    }
    ctx.restore();
    boxes.push({ kind, x: left, y: top, width: boxWidth, height: boxHeight });
  }
  return boxes;
}
