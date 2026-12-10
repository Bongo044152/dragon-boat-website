import { useState, type FormEvent } from 'react';

type LoginProps = {
  onLogin: (username: string, password: string) => Promise<void>;
};

export function LoginPage({ onLogin }: LoginProps) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    const username = String(form.get('username')).trim();
    if (!username) {
      setError('請輸入帳號。');
      return;
    }
    setPending(true);
    setError('');
    try {
      await onLogin(username, String(form.get('password')));
    } catch (reason) {
      setError(reason instanceof Error && !(reason instanceof TypeError)
        ? reason.message : '無法連線至伺服器，請稍後再試。');
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="login">
      <section className="panel" aria-labelledby="login-title">
        <p className="login-project">室內龍舟划槳 Demo</p>
        <h1 id="login-title">登入</h1>
        <p className="login-note">請使用專題團隊提供的帳號登入。</p>
        <form method="post" onSubmit={submit}>
          <label>帳號
            <input name="username" autoComplete="username" maxLength={64} required disabled={pending} />
          </label>
          <label>密碼
            <input name="password" type="password" autoComplete="current-password" maxLength={256} required disabled={pending} />
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="button button-primary" disabled={pending}>
            {pending ? '登入中…' : '登入'}
          </button>
        </form>
      </section>
    </main>
  );
}
