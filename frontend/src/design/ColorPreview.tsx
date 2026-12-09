import { useEffect, useState } from 'react';
import './preview.css';

const fields = [
  { key: 'background', label: '背景', variable: '--page-background' },
  { key: 'surface', label: '卡片', variable: '--surface' },
  { key: 'drop', label: '拖放區', variable: '--drop-background' },
  { key: 'accent', label: '按鈕與狀態', variable: '--accent' },
] as const;

type Palette = Record<(typeof fields)[number]['key'], string>;

const palettes: { label: string; colors: Palette }[] = [
  { label: '目前配色', colors: { background: '#0d1724', surface: '#172434', drop: '#111e2c', accent: '#8fd2bd' } },
  { label: '深霧藍', colors: { background: '#0c172b', surface: '#182842', drop: '#111e35', accent: '#a8cafd' } },
  { label: '石墨青', colors: { background: '#101917', surface: '#1b2b29', drop: '#142120', accent: '#9ad6ce' } },
];

function initialPalette(): Palette {
  const query = new URLSearchParams(location.search);
  const colors = { ...palettes[0].colors };
  for (const { key } of fields) {
    const value = query.get(key);
    if (value && /^[0-9a-f]{6}$/i.test(value)) colors[key] = `#${value.toLowerCase()}`;
  }
  return colors;
}

export function ColorPreview() {
  const [colors, setColors] = useState(initialPalette);

  useEffect(() => {
    const url = new URL(location.href);
    for (const { key, variable } of fields) {
      document.documentElement.style.setProperty(variable, colors[key]);
      url.searchParams.set(key, colors[key].slice(1));
    }
    history.replaceState(history.state, '', url);
  }, [colors]);

  return (
    <aside className="design-preview" aria-labelledby="design-heading">
      <details className="shell">
        <summary id="design-heading">調整配色</summary>
        <div className="design-presets">
          {palettes.map(({ label, colors: preset }) => (
            <button key={label} type="button" className="button button-outline" onClick={() => setColors(preset)}>
              {label}
            </button>
          ))}
        </div>
        <div className="design-fields">
          {fields.map(({ key, label }) => (
            <label key={key} className="design-field">
              <span>{label}</span>
              <input type="color" value={colors[key]} onChange={(event) => {
                const value = event.currentTarget.value;
                setColors((previous) => ({ ...previous, [key]: value }));
              }} />
              <code aria-hidden="true">{colors[key]}</code>
            </label>
          ))}
        </div>
        <p>選好的顏色會保留在目前網址。把網址貼回聊天即可交付配色。</p>
      </details>
    </aside>
  );
}
