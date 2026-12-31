import { StrokeStats, metrics, show } from './StrokeStats';
import { angleName, meanDeviation, type Stroke } from './strokeMetrics';

const headline = ['rate', 'entry', 'exit', 'drive', 'recovery', 'distance'];

type Props = {
  strokes: Stroke[]; time: number;
  onSeek: (time: number) => void;
  onFix: () => void;
  metric: string; onMetric: (key: string) => void;
  chart: boolean;
};

// 上半是目前這一槳和平均的差距，下半是整段的統計
export function StrokePanel({ strokes, time, onSeek, onFix, metric: selected, onMetric, chart }: Props) {
  if (!strokes.length) {
    return (
      <div className="empty-note">
        <h3>還沒有每槳數據</h3>
        <p>需要偵測到連續 3 槳以上。有水平線時先對準水面，再看看槳葉延伸比例。</p>
        <button type="button" className="button button-primary" onClick={onFix}>調整水平線</button>
      </div>
    );
  }
  let current = -1;
  while (current + 1 < strokes.length && strokes[current + 1].start <= time + 0.0001) current++;
  const stroke = strokes[current];

  return (
    <>
      <section className="stroke-card" aria-label="目前這一槳">
        <header>
          <h3>{stroke ? `第 ${current + 1} 槳` : '還沒開始划'}</h3>
          <span>共 {strokes.length} 槳</span>
        </header>
        <dl className="metric-tiles">
          {headline.map(key => {
            const metric = metrics.find(item => item.key === key)!;
            const value = stroke && metric.value(stroke);
            const gap = stroke && value! - meanDeviation(strokes.map(metric.value)).mean;
            return (
              <div key={key}>
                <dt>{angleName(key, strokes[0].water) ?? metric.label}</dt>
                <dd>{value === undefined ? '—' : show(value, metric.digits)}<small>{metric.unit}</small></dd>
                <dd className="gap">{gap === undefined || Number.isNaN(gap) ? '' : `較平均 ${gap >= 0 ? '+' : '−'}${Math.abs(gap).toFixed(metric.digits)}`}</dd>
              </div>
            );
          })}
        </dl>
      </section>
      <StrokeStats strokes={strokes} onSeek={onSeek}
        selected={selected} onSelect={onMetric} chart={chart} />
    </>
  );
}
