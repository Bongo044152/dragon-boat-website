import { Help } from './controls';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { SectionHelp } from './SectionHelp';
import { angleName, clock, meanDeviation, type Stroke } from './strokeMetrics';

type Metric = { key: string; label: string; unit: string; digits: number; value: (stroke: Stroke) => number };

export const metrics: Metric[] = [
  { key: 'rate', label: '槳頻', unit: '槳/分', digits: 1, value: s => s.rate },
  { key: 'drive', label: '拉槳時間', unit: '毫秒', digits: 0, value: s => s.drive },
  { key: 'recovery', label: '回槳時間', unit: '毫秒', digits: 0, value: s => s.recovery },
  // 還沒有比例尺，換算不出實際距離，一律顯示 N/A
  { key: 'distance', label: '划槳距離', unit: '', digits: 0, value: () => NaN },
  { key: 'entry', label: '入水角度', unit: '°', digits: 1, value: s => s.entryAngle },
  { key: 'exit', label: '出水角度', unit: '°', digits: 1, value: s => s.exitAngle },
  { key: 'forward', label: '向前最大角度', unit: '°', digits: 1, value: s => s.forward },
  { key: 'backward', label: '向後最大角度', unit: '°', digits: 1, value: s => -s.backward },
  { key: 'driveMax', label: '拉槳最大角速度', unit: '°/秒', digits: 0, value: s => s.driveMax },
  { key: 'driveMean', label: '拉槳平均角速度', unit: '°/秒', digits: 0, value: s => s.driveMean },
  { key: 'driveGap', label: '拉槳角速度差', unit: '°/秒', digits: 0, value: s => s.driveMax - s.driveMean },
  { key: 'recoveryMax', label: '回槳最大角速度', unit: '°/秒', digits: 0, value: s => s.recoveryMax },
  { key: 'recoveryMean', label: '回槳平均角速度', unit: '°/秒', digits: 0, value: s => s.recoveryMean },
  { key: 'recoveryGap', label: '回槳角速度差', unit: '°/秒', digits: 0, value: s => s.recoveryMax - s.recoveryMean },
];

export const show = (value: number, digits: number) => Number.isFinite(value) ? value.toFixed(digits) : 'N/A';

type Props = {
  strokes: Stroke[];
  onSeek: (time: number) => void;
  selected: string; onSelect: (key: string) => void;
  chart: boolean; // 圖放在這裡；螢幕夠高時改放在影片下方
};

export function StrokeStats({ strokes, onSeek, selected, onSelect, chart }: Props) {

  return (
    <section className="stroke-stats" aria-label="每槳統計">
      <SectionHelp title="每槳統計">
        <p>槳數只計算連續划槳的部分，開頭與結尾的靜止、試划不列入。</p>
        <p>{strokes[0].water ? '入水、出水' : '拉槳開始、結束'}角度以水平為 0°；向前、向後最大角度以鉛直為 0°。</p>
        <p>{strokes[0].water ? '拉槳算到槳葉離開水面為止。' : '水平線關閉中：拉槳是槳頭從最前方划到最後方。'}</p>
        <p>划槳距離要有比例尺才能換算，目前顯示 N/A。</p>
      </SectionHelp>
        <p className="stroke-stats-total">
        共 <strong>{strokes.length}</strong> 槳，累積 <strong>{strokes.reduce((sum, s) => sum + s.end - s.start, 0).toFixed(1)}</strong> 秒
      </p>
      <div className="stroke-stats-grid" role="group" aria-label="平均 ± 標準差，點選可看逐槳變化">
        {metrics.map(item => {
          const { mean, deviation } = meanDeviation(strokes.map(item.value));
          return (
            <button key={item.key} type="button" disabled={item.key === 'distance'} aria-pressed={item.key === selected} onClick={() => onSelect(item.key)}>
              <span>{angleName(item.key, strokes[0]?.water !== false) ?? item.label}</span>
              <span><strong>{show(mean, item.digits)}</strong>{Number.isFinite(deviation ?? NaN) && ` ± ${deviation!.toFixed(item.digits)}`} {item.unit}</span>
            </button>
          );
        })}
      </div>
      {chart && <StrokeChart strokes={strokes} selected={selected} onSeek={onSeek} />}
      {chart && <details className="stroke-stats-table">
        <summary>逐槳表格</summary>
        <StrokeTable strokes={strokes} onSeek={onSeek} />
      </details>}
    </section>
  );
}

export function StrokeTable({ strokes, onSeek }: { strokes: Stroke[]; onSeek: (time: number) => void }) {
  return (
    <div tabIndex={0} role="region" aria-label="逐槳表格">
      <table>
        <thead><tr><th scope="col">槳</th><th scope="col">開始</th>
          {metrics.map(item => <th scope="col" key={item.key}>{angleName(item.key, strokes[0]?.water !== false) ?? item.label}<small>{item.unit}</small></th>)}</tr></thead>
        <tbody>{strokes.map((stroke, index) => (
          <tr key={stroke.start}>
            <th scope="row"><button type="button" aria-label={`跳到第 ${index + 1} 槳`} onClick={() => onSeek(stroke.start)}>{index + 1}</button></th>
            <td>{clock(stroke.start)}</td>
            {metrics.map(item => <td key={item.key}>{show(item.value(stroke), item.digits)}</td>)}
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

const margin = { left: 40, right: 10, top: 12, bottom: 24 };

export function StrokeChart({ strokes, selected, onSeek, fill }: {
  strokes: Stroke[]; selected: string; onSeek: (time: number) => void;
  fill?: boolean; // 高度跟著容器
}) {
  const metric = metrics.find(item => item.key === selected)!;
  const label = angleName(metric.key, strokes[0]?.water !== false) ?? metric.label;
  const [hover, setHover] = useState<number | null>(null);
  // 照實際像素畫，放寬或拉高時字不會跟著變大
  const area = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 360, height: 200 });
  useEffect(() => {
    const element = area.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 80) setSize({ width, height: fill ? Math.max(90, height) : 200 });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [fill]);
  const values = strokes.map(metric.value);
  const { mean, deviation } = meanDeviation(values);
  const [min, max] = [Math.min(...values), Math.max(...values)];
  // 依可用空間決定細節：點距夠大才畫圓點、標數值，圖夠寬才列摘要
  const spacing = (size.width - margin.left - margin.right) / Math.max(1, strokes.length - 1);
  const dots = spacing >= 14;
  const labelled = spacing >= 40 && size.height >= 150;
  const detailed = size.width >= 560;
  const box = { ...size, ...margin, top: labelled ? 22 : margin.top };
  const ticks = niceTicks(min, max, Math.max(4, Math.min(8, Math.floor((size.height - 40) / 36))));
  const [low, high] = [ticks[0], ticks.at(-1)!];
  const x = (index: number) => box.left + (box.width - box.left - box.right) * (strokes.length > 1 ? index / (strokes.length - 1) : 0.5);
  const y = (value: number) => box.height - box.bottom - (box.height - box.top - box.bottom) * (value - low) / (high - low);
  const every = Math.max(1, Math.ceil(22 / spacing));
  const active = hover !== null && hover < strokes.length ? hover : null;
  const nearest = (event: PointerEvent<SVGSVGElement>) => {
    const area = event.currentTarget.getBoundingClientRect();
    const position = (event.clientX - area.left) / area.width * box.width;
    const ratio = (position - box.left) / (box.width - box.left - box.right);
    return Math.max(0, Math.min(strokes.length - 1, Math.round(ratio * (strokes.length - 1))));
  };
  return (
    <figure className={fill ? 'stroke-chart is-fill' : 'stroke-chart'}>
      <figcaption>{label}（{metric.unit}）<Help label="折線圖">虛線為平均，淡色帶是平均 ±1 個標準差。點選可跳到那一槳。</Help>
        {detailed && <span className="stroke-chart-summary">
          平均 {mean.toFixed(metric.digits)}{deviation !== null && ` ± ${deviation.toFixed(metric.digits)}`}
          ・最高 {max.toFixed(metric.digits)}（第 {values.indexOf(max) + 1} 槳）
          ・最低 {min.toFixed(metric.digits)}（第 {values.indexOf(min) + 1} 槳）
        </span>}
      </figcaption>
      <div ref={area}>
        <svg viewBox={`0 0 ${box.width} ${box.height}`} width={box.width} height={box.height} role="img" aria-label={`${label}逐槳折線圖，數值見逐槳表格`}
          onPointerMove={event => setHover(nearest(event))} onPointerLeave={() => setHover(null)}
          onClick={event => onSeek(strokes[nearest(event as unknown as PointerEvent<SVGSVGElement>)].start)}>
          {ticks.map(tick => <g key={tick}>
            <line className="stroke-chart-grid" x1={box.left} x2={box.width - box.right} y1={y(tick)} y2={y(tick)} />
            <text x={box.left - 8} y={y(tick)} dy="0.35em" textAnchor="end">{Number(tick.toFixed(2))}</text>
          </g>)}
          {deviation !== null && <rect className="stroke-chart-band" x={box.left} width={Math.max(0, box.width - box.left - box.right)}
            y={y(Math.min(high, mean + deviation))} height={Math.max(0, y(Math.max(low, mean - deviation)) - y(Math.min(high, mean + deviation)))} />}
          {strokes.map((stroke, index) => index % every === 0 && (
            <text key={stroke.start} x={x(index)} y={box.height - 6} textAnchor="middle">{index + 1}</text>
          ))}
          <line className="stroke-chart-mean" x1={box.left} x2={box.width - box.right} y1={y(mean)} y2={y(mean)} />
          <polyline points={values.map((value, index) => `${x(index)},${y(value)}`).join(' ')} />
          {dots && values.map((value, index) => <circle key={strokes[index].start} className="stroke-chart-dot" cx={x(index)} cy={y(value)} r="3" />)}
          {labelled && values.map((value, index) => <text key={strokes[index].start} className="stroke-chart-value" x={x(index)} y={y(value) - 8}
            textAnchor={index === 0 ? 'start' : index === values.length - 1 ? 'end' : 'middle'}>{value.toFixed(metric.digits)}</text>)}
          {active !== null && <>
            <line className="stroke-chart-cursor" x1={x(active)} x2={x(active)} y1={box.top} y2={box.height - box.bottom} />
            <circle cx={x(active)} cy={y(values[active])} r="5" />
          </>}
        </svg>
        {active !== null && <div className="stroke-chart-tip" style={{
          left: `${x(active) / box.width * 100}%`, translate: `-${x(active) / box.width * 100}% 0`,
        }}>第 {active + 1} 槳 · {clock(strokes[active].start)} · <strong>{values[active].toFixed(metric.digits)}</strong> {metric.unit}</div>}
      </div>
    </figure>
  );
}

function niceTicks(low: number, high: number, count: number) {
  // 每槳數值都一樣時，上下各留一點，線畫在中間
  if (high === low) {
    const room = Math.abs(high) * 0.1 || 1;
    [low, high] = [low - room, high + room];
  }
  const span = high - low;
  const power = 10 ** Math.floor(Math.log10(span / count));
  const step = [1, 2, 5, 10].map(factor => factor * power).find(size => size >= span / count)!;
  const ticks = [Math.floor(low / step) * step];
  while (ticks.at(-1)! < high || ticks.length < 2) ticks.push(ticks[0] + ticks.length * step);
  return ticks;
}
