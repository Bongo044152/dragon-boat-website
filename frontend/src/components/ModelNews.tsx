import { useEffect, useId, useRef, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { onBackdrop } from './backdrop';

// 換模型時改這裡；看過舊版公告的人會再看到一次。
const version = 'v1.5';
const seenKey = 'dragon-news-seen';

export function ModelNews({ guide }: { guide: RefObject<HTMLDialogElement | null> }) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(seenKey) === version) return;
    } catch {
      // 存不了「看過」就不自動跳，免得每次進站都出現。
      return;
    }
    const show = () => dialog.current?.showModal();
    const welcome = guide.current;
    // 歡迎視窗的 effect 排在後面，等它決定要不要開；有開就等它關掉再跳。
    const timer = window.setTimeout(() => {
      if (welcome?.open) welcome.addEventListener('close', show, { once: true });
      else show();
    });
    return () => {
      window.clearTimeout(timer);
      welcome?.removeEventListener('close', show);
    };
  }, [guide]);

  return (
    <>
      <button type="button" className="model-version" aria-haspopup="dialog" title="模型更新內容"
        onClick={() => dialog.current?.showModal()}>模型 {version}</button>
      {/* 掛到 body，免得繼承標頭的文字樣式 */}
      {createPortal(<dialog ref={dialog} className="app-dialog news-dialog" aria-labelledby={titleId}
        onClose={() => {
          try {
            window.localStorage.setItem(seenKey, version);
          } catch {
            // 瀏覽器不給存也要能關閉。
          }
        }}
        {...onBackdrop(element => element.close())}>
        <h2 id={titleId}>模型更新：{version}</h2>
        <p>槳的位置改由新版模型 {version} 判讀。快速回槳、槳轉向鏡頭和開頭靜止時，判讀比之前穩定。</p>
        <form method="dialog">
          <button type="submit" className="button button-primary">知道了</button>
        </form>
      </dialog>, document.body)}
    </>
  );
}
