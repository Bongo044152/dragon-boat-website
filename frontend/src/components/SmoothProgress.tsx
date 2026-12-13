import { useEffect, useRef } from 'react';

// 伺服器約每 2 秒回報一次進度，中間由前端補間，讓進度條連續前進。
export function SmoothProgress({ label, value, max }: { label: string; value: number; max: number }) {
  const bar = useRef<HTMLProgressElement>(null);

  useEffect(() => {
    const element = bar.current;
    if (!element) return;
    const from = element.value;
    const start = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const ratio = Math.min(1, (now - start) / 2000);
      element.value = from + (value - from) * ratio;
      if (ratio < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [value]);

  return <progress ref={bar} aria-label={label} max={max} />;
}
