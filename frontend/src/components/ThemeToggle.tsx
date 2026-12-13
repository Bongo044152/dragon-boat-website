import { useEffect, useLayoutEffect, useState } from 'react';
import '../styles/theme.css';

type Theme = 'light' | 'dark';
const preferenceKey = 'dragon-color-theme';

const systemDark = window.matchMedia('(prefers-color-scheme: dark)');

function savedTheme(): Theme | null {
  try {
    const saved = localStorage.getItem(preferenceKey);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // The toggle still works when browser storage is unavailable.
  }
  return null;
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(() => savedTheme() ?? (systemDark.matches ? 'dark' : 'light'));
  const next = theme === 'light' ? 'dark' : 'light';
  const label = next === 'dark' ? '切換至深色模式' : '切換至淺色模式';

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  // 使用者沒有自己切換過，就跟著系統設定。
  useEffect(() => {
    const follow = () => { if (!savedTheme()) setTheme(systemDark.matches ? 'dark' : 'light'); };
    systemDark.addEventListener('change', follow);
    return () => systemDark.removeEventListener('change', follow);
  }, []);

  return (
    <button type="button" className="button theme-toggle" aria-label={label} title={label} onClick={() => {
      setTheme(next);
      try { localStorage.setItem(preferenceKey, next); } catch { /* In-memory preference is sufficient. */ }
    }}>
      <span aria-hidden="true">{next === 'dark' ? '☾' : '☀'}</span>
    </button>
  );
}
