import { lazy, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { LoginPage } from './pages/LoginPage';
import './styles/main.css';

const DemoPage = lazy(async () => ({ default: (await import('./pages/DemoPage')).DemoPage }));
const Colors = import.meta.env.DEV && new URLSearchParams(location.search).has('design')
  ? lazy(async () => ({ default: (await import('./design/ColorPreview')).ColorPreview }))
  : null;

async function hasSession() {
  const response = await fetch('/api/auth/session', { cache: 'no-store' });
  if (response.status === 401) return false;
  if (!response.ok || !(await response.json()).username) throw new Error('無法確認登入狀態。');
  return true;
}

function App() {
  const [state, setState] = useState<'checking' | 'login' | 'ready' | 'offline'>('checking');

  async function check() {
    try {
      setState(await hasSession() ? 'ready' : 'login');
    } catch {
      setState('offline');
    }
  }

  useEffect(() => {
    void check();
  }, []);

  async function login(username: string, password: string) {
    const response = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    if (response.status === 401) throw new Error('帳號或密碼錯誤，請重新輸入。');
    if (!response.ok) throw new Error('登入服務暫時無法使用，請稍後再試。');
    if (!await hasSession()) throw new Error('無法維持登入，請確認瀏覽器允許 Cookie。');
    setState('ready');
  }

  if (state === 'login') return <LoginPage onLogin={login} />;
  if (state === 'offline') return (
    <main className="login">
      <section className="panel">
        <p role="alert">無法連線至登入服務，請稍後再試。</p>
        <button className="button button-primary" onClick={() => { setState('checking'); void check(); }}>重新連線</button>
      </section>
    </main>
  );
  const loading = <p className="shell" role="status">載入中…</p>;
  if (state === 'checking') return loading;
  return <Suspense fallback={loading}>{Colors && <Colors />}<DemoPage /></Suspense>;
}

createRoot(document.getElementById('root')!).render(<App />);
