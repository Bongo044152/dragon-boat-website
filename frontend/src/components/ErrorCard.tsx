import { useEffect, useState } from 'react';

// 網站端的狀況用橘黃色，使用者要處理的問題用紅色。
function describe(message: string) {
  if (/中斷|中止|取消了/.test(message)) return { tone: 'warning', title: '分析已中斷' };
  if (/已結束/.test(message)) return { tone: 'warning', title: '分析已結束' };
  if (/維護|名額|稍後|同一個網路|雲端視窗/.test(message)) return { tone: 'warning', title: '請稍候再試' };
  return { tone: 'danger', title: '無法完成' };
}

export function ErrorCard({ message }: { message: string }) {
  // 訊息清掉後保留最後一則，讓離開動畫播完。
  const [shown, setShown] = useState(message);
  if (message && message !== shown) setShown(message);
  useEffect(() => {
    if (message) return;
    const timer = window.setTimeout(() => setShown(''), 200);
    return () => window.clearTimeout(timer);
  }, [message]);

  if (!shown) return null;
  const { tone, title } = describe(shown);
  return (
    <div className={`error-card is-${tone}${message ? '' : ' is-leaving'}`} role="alert">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 4 2.5 20h19zM12 10v4M12 17h.01" />
      </svg>
      <div>
        <strong>{title}</strong>
        <p>{shown}</p>
      </div>
    </div>
  );
}
