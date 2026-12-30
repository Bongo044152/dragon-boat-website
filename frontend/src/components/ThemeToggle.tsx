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
    <button type="button" className="button button-outline theme-toggle" aria-label={label} title={label} onClick={() => {
      setTheme(next);
      try { localStorage.setItem(preferenceKey, next); } catch { /* In-memory preference is sufficient. */ }
    }}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {next === 'dark' ? <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z" />
          : <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>}
      </svg>
    </button>
  );
}
