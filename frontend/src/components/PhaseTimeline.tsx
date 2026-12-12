import type { paddlePhases } from './paddlePhases';

type Props = {
  events: ReturnType<typeof paddlePhases>['events'];
  emptyMessage: string;
  duration: number;
  time: number;
  onSeek: (time: number) => void;
};

export function PhaseTimeline({ events, duration, time, onSeek, emptyMessage }: Props) {
  const position = (seconds: number) => `${Math.max(0, Math.min(100, seconds / (duration || 1) * 100))}%`;
  const format = (seconds: number) => `${seconds.toFixed(2)} 秒`;
  let latest: Props['events'][number] | undefined;
  for (const event of events) {
    if (event.time > time + 0.001) break;
    latest = event;
  }
  const describe = (event: Omit<Props['events'][number], 'start'>) =>
    `${event.type === 'entry' ? '入水' : '出水'} ${format(event.time)} · ${event.angle.toFixed(1)}°`;

  return (
    <section className="phase-timeline" aria-label="入水與回槳時間軸">
      <div className="phase-timeline-heading">
        <h3>動作時間軸</h3>
        <span>估算角度以水平為 0°，垂直為 90°</span>
      </div>
      {events.length ? (
        <>
          <div className="phase-timeline-rows">
            {(['entry', 'exit'] as const).map((type) => (
              <div className="phase-lane" key={type}>
                <span>{type === 'entry' ? '入水' : '出水'}</span>
                <div className="phase-track">
                  <span className="phase-playhead" aria-hidden="true" style={{ left: position(time) }} />
                  {events.filter((event) => event.type === type).map((event, index) => (
                    <button key={index} type="button" className={`phase-marker phase-${type}`}
                      style={{ left: position(event.time) }}
                      aria-label={describe(event)}
                      title={describe(event)} onClick={() => onSeek(event.time)} />
                  ))}
                </div>
              </div>
            ))}
            {(['exit', 'entry'] as const).map(type => {
              const label = type === 'exit' ? '水中' : '回槳';
              return (
                <div className="phase-lane" key={type}>
                  <span>{label}</span>
                  <div className="phase-track">
                    <span className="phase-playhead" aria-hidden="true" style={{ left: position(time) }} />
                    {events.map(event => {
                      const { start } = event;
                      if (!start || event.type !== type) return null;
                      const length = event.time - start.time;
                      const summary = `${label}持續 ${format(length)}`;
                      return (
                        <button type="button" key={start.time}
                          className={type === 'exit' ? 'phase-immersed' : 'phase-recovery'}
                          style={{ left: position(start.time), width: position(length) }}
                          aria-label={`${summary}，${describe(start)} 至 ${describe(event)}`}
                          onClick={() => onSeek(start.time)}>
                          <span className="phase-tip" style={{ left: '50%',
                            transform: `translateX(-${position(start.time + length / 2)})` }}>{summary}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            <div className="phase-lane phase-axis">
              <span />
              <div><span>0 秒</span><span>{format(duration)}</span></div>
            </div>
          </div>
          <div className="phase-current">
            {latest && <span>{describe(latest)}</span>}
            {latest?.start && <span>{latest.type === 'exit' ? '水中' : '回槳'}持續 {format(latest.time - latest.start.time)}</span>}
            {!latest && <span>點選標記或區段回看</span>}
          </div>
        </>
      ) : <p className="phase-empty">{emptyMessage}</p>}
    </section>
  );
}
