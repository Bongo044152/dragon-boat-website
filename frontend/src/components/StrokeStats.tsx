import { useDeferredValue, useId, useMemo, useState, type PointerEvent } from 'react';
import type { PaddleResult } from './ResultPlayer';
import { SectionHelp } from './SectionHelp';
import { clock, meanDeviation, strokesCsv, strokeStats, type FinishRule, type Stroke } from './strokeStats';

type Metric = { key: string; label: string; unit: string; digits: number; value: (stroke: Stroke) => number };

const metrics: Metric[] = [
  { key: 'rate', label: '槳頻', unit: '槳/分', digits: 1, value: s => s.rate },
  { key: 'drive', label: '拉槳時間', unit: '毫秒', digits: 0, value: s => s.drive },
  { key: 'recovery', label: '回槳時間', unit: '毫秒', digits: 0, value: s => s.recovery },
  { key: 'distance', label: '划槳距離', unit: '% 槳長', digits: 0, value: s => s.distance },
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

type Props = {
  result: PaddleResult; line: number; blade: number;
  onSeek: (time: number) => void; onDownload: (csv: Blob) => void;
};

export function StrokeStats({ result, line, blade, onSeek, onDownload }: Props) {
  const [finish, setFinish] = useState<FinishRule>('turn');
  const [selected, setSelected] = useState('rate');
  const finishId = useId();
  const settledLine = useDeferredValue(line);
  const settledBlade = useDeferredValue(blade);
  const strokes = useMemo(() => strokeStats(result, settledLine, settledBlade, finish), [result, settledLine, settledBlade, finish]);
  const metric = metrics.find(item => item.key === selected)!;
  const name = (item: Metric) => item.key === 'exit' && finish === 'turn' ? '拉槳結束角度' : item.label;

  return (
    <section className="stroke-stats" aria-label="每槳統計">
      <SectionHelp title="每槳統計">
        <p>槳數只計算連續划槳的部分，開頭與結尾的靜止、試划不列入。</p>
        <p>入水、出水與拉槳結束角度以水平為 0°；向前、向後最大角度以鉛直為 0°。</p>
        <p>船槳機沒有真正的水面，建議拉槳結束取「槳頭到最後方」。</p>
        <p>划槳距離尚無比例尺，以畫面中槳長的百分比表示。</p>
      </SectionHelp>
      <div className="stroke-stats-bar">
        <label htmlFor={finishId}>拉槳結束</label>
        <select id={finishId} value={finish} onChange={event => setFinish(event.currentTarget.value as FinishRule)}>
          <option value="turn">槳頭到最後方</option>
          <option value="exit">槳葉離開水線</option>
        </select>
        <button type="button" className="button button-outline" disabled={!strokes.length}
          onClick={() => onDownload(strokesCsv(strokes, finish))}>下載每槳數據</button>
      </div>
      {strokes.length === 0 ? <p className="phase-empty">沒有找到連續 3 槳以上的完整划槳。請確認水平線與槳葉比例。</p> : <>
        <p className="stroke-stats-total">
          共 <strong>{strokes.length}</strong> 槳，累積 <strong>{strokes.reduce((sum, s) => sum + s.end - s.start, 0).toFixed(1)}</strong> 秒
          （{clock(strokes[0].start)}–{clock(strokes.at(-1)!.end)}）
        </p>
        <div className="stroke-stats-grid" role="group" aria-label="平均 ± 標準差，點選可看逐槳變化">
          {metrics.map(item => {
            const { mean, deviation } = meanDeviation(strokes.map(item.value));
            return (
              <button key={item.key} type="button" aria-pressed={item.key === selected} onClick={() => setSelected(item.key)}>
                <span>{name(item)}</span>
                <span><strong>{mean.toFixed(item.digits)}</strong>{deviation !== null && ` ± ${deviation.toFixed(item.digits)}`} {item.unit}</span>
              </button>
            );
          })}
        </div>
        <StrokeChart strokes={strokes} metric={metric} label={name(metric)} onSeek={onSeek} />
        <details className="stroke-stats-table">
          <summary>逐槳表格</summary>
          <div tabIndex={0} role="region" aria-label="逐槳表格">
            <table>
              <thead><tr><th scope="col">槳</th><th scope="col">開始</th>
                {metrics.map(item => <th scope="col" key={item.key}>{name(item)}<small>{item.unit}</small></th>)}</tr></thead>
              <tbody>{strokes.map((stroke, index) => (
                <tr key={stroke.start}>
                  <th scope="row"><button type="button" aria-label={`跳到第 ${index + 1} 槳`} onClick={() => onSeek(stroke.start)}>{index + 1}</button></th>
                  <td>{clock(stroke.start)}</td>
                  {metrics.map(item => <td key={item.key}>{item.value(stroke).toFixed(item.digits)}</td>)}
                </tr>
              ))}</tbody>
            </table>
          </div>
        </details>
      </>}
    </section>
  );
}

const box = { width: 720, height: 220, left: 48, right: 14, top: 14, bottom: 26 };

function StrokeChart({ strokes, metric, label, onSeek }: { strokes: Stroke[]; metric: Metric; label: string; onSeek: (time: number) => void }) {
  const [hover, setHover] = useState<number | null>(null);
  const values = strokes.map(metric.value);
  const { mean } = meanDeviation(values);
  const ticks = niceTicks(Math.min(...values), Math.max(...values));
  const [low, high] = [ticks[0], ticks.at(-1)!];
  const x = (index: number) => box.left + (box.width - box.left - box.right) * (strokes.length > 1 ? index / (strokes.length - 1) : 0.5);
  const y = (value: number) => box.height - box.bottom - (box.height - box.top - box.bottom) * (value - low) / (high - low);
  const every = Math.max(1, Math.ceil(strokes.length / 10));
  const active = hover !== null && hover < strokes.length ? hover : null;
  const nearest = (event: PointerEvent<SVGSVGElement>) => {
    const area = event.currentTarget.getBoundingClientRect();
    const position = (event.clientX - area.left) / area.width * box.width;
    const ratio = (position - box.left) / (box.width - box.left - box.right);
    return Math.max(0, Math.min(strokes.length - 1, Math.round(ratio * (strokes.length - 1))));
  };
  return (
    <figure className="stroke-chart">
      <figcaption>{label}（{metric.unit}）<span>虛線為平均，點選可跳到那一槳</span></figcaption>
      <div>
        <svg viewBox={`0 0 ${box.width} ${box.height}`} role="img" aria-label={`${label}逐槳折線圖，數值見逐槳表格`}
          onPointerMove={event => setHover(nearest(event))} onPointerLeave={() => setHover(null)}
          onClick={event => onSeek(strokes[nearest(event as unknown as PointerEvent<SVGSVGElement>)].start)}>
          {ticks.map(tick => <g key={tick}>
            <line className="stroke-chart-grid" x1={box.left} x2={box.width - box.right} y1={y(tick)} y2={y(tick)} />
            <text x={box.left - 8} y={y(tick)} dy="0.35em" textAnchor="end">{Number(tick.toFixed(2))}</text>
          </g>)}
          {strokes.map((stroke, index) => index % every === 0 && (
            <text key={stroke.start} x={x(index)} y={box.height - 6} textAnchor="middle">{index + 1}</text>
          ))}
          <line className="stroke-chart-mean" x1={box.left} x2={box.width - box.right} y1={y(mean)} y2={y(mean)} />
          <polyline points={values.map((value, index) => `${x(index)},${y(value)}`).join(' ')} />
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

function niceTicks(low: number, high: number) {
  const span = high - low || Math.abs(high) || 1;
  const power = 10 ** Math.floor(Math.log10(span / 4));
  const step = [1, 2, 5, 10].map(factor => factor * power).find(size => size >= span / 4)!;
  const ticks = [Math.floor(low / step) * step];
  while (ticks.at(-1)! < high || ticks.length < 2) ticks.push(ticks[0] + ticks.length * step);
  return ticks;
}
