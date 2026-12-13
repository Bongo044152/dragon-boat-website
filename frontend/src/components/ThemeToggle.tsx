import { useLayoutEffect, useState } from 'react';
import '../styles/theme.css';

type Theme = 'light' | 'dark';
const preferenceKey = 'dragon-color-theme';

function initialTheme(): Theme {
  try {
    const saved = localStorage.getItem(preferenceKey);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // The toggle still works when browser storage is unavailable.
  }
  return getComputedStyle(document.documentElement).colorScheme === 'dark' ? 'dark' : 'light';
}

export function ThemeToggle() {
  const [theme, setTheme] = useState(initialTheme);
  const next = theme === 'light' ? 'dark' : 'light';
  const label = next === 'dark' ? '切換至深色模式' : '切換至淺色模式';

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  return (
    <button type="button" className="button theme-toggle" aria-label={label} title={label} onClick={() => {
      setTheme(next);
      try { localStorage.setItem(preferenceKey, next); } catch { /* In-memory preference is sufficient. */ }
    }}>
      <span aria-hidden="true">{next === 'dark' ? '☾' : '☀'}</span>
    </button>
  );
}
