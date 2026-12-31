import { useEffect, useId, useState, type RefObject } from 'react';
import { Checkbox } from './Checkbox';
import { onBackdrop } from './backdrop';

const hiddenKey = 'dragon-welcome-hidden';

function isHidden() {
  try {
    return window.localStorage.getItem(hiddenKey) !== null;
  } catch {
    // Show the guide when the browser blocks access to storage.
    return false;
  }
}

export function WelcomeDialog({ dialog }: { dialog: RefObject<HTMLDialogElement | null> }) {
  const titleId = useId();
  const detailsId = useId();
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [hide, setHide] = useState(false);
  // 進站自動跳出才有「不再顯示」；從「使用說明」開啟時沒有。
  const [automatic, setAutomatic] = useState(false);

  useEffect(() => {
    if (isHidden()) return;
    setAutomatic(true);
    setSecondsLeft(2);
    dialog.current?.showModal();
    // 進站自動跳出時不要讓勾選框帶著焦點框。
    dialog.current?.focus();
    const halfway = window.setTimeout(() => setSecondsLeft(1), 1000);
    const ready = window.setTimeout(() => setSecondsLeft(0), 2000);
    return () => {
      window.clearTimeout(halfway);
      window.clearTimeout(ready);
    };
  }, [dialog]);

  return (
    <dialog ref={dialog} tabIndex={-1} className="app-dialog welcome-dialog" aria-labelledby={titleId} aria-describedby={detailsId}
      onClose={() => setAutomatic(false)}
      // 進站自動跳出的那次一定要按按鈕；從「使用說明」開啟的可用 Esc 或點空白處關閉。
      onKeyDown={event => { if (automatic && event.key === 'Escape') event.preventDefault(); }}
      onCancel={event => { if (automatic) event.preventDefault(); }}
      {...onBackdrop(element => { if (!automatic) element.close(); })}>
      <h2 id={titleId}>歡迎使用龍舟划槳分析</h2>
      <div id={detailsId}>
        <ol className="welcome-steps">
          <li><strong>上傳影片</strong><span>選 MP4 或 MOV，可先裁掉前後，再上傳分析</span></li>
          <li><strong>查看結果</strong><span>播放槳影，逐槳查看數據</span></li>
          <li><strong>匯出保存</strong><span>離開或更換影片前先匯出</span></li>
        </ol>
        <p className="welcome-note">上傳的影片交給模型分析，並暫時保存。提供回饋時，可以選擇是否讓團隊保留影片用於訓練。</p>
      </div>
      <form method="dialog" onSubmit={(event) => {
        if (secondsLeft > 0) {
          event.preventDefault();
          return;
        }
        if (!automatic || !hide) return;
        try {
          window.localStorage.setItem(hiddenKey, '1');
        } catch {
          // Close the guide even when the browser blocks storage.
        }
      }}>
        {automatic && <label className="welcome-option"><Checkbox checked={hide} onChange={(event) => setHide(event.currentTarget.checked)} /> <span className="option-text">不再顯示</span></label>}
        <button type="submit" className="button button-primary welcome-start" disabled={secondsLeft > 0}>
          <span className="welcome-countdown" aria-hidden="true">
            {secondsLeft > 0 && <><span className="welcome-stopwatch" />{secondsLeft}</>}
          </span>
          我知道了
        </button>
      </form>
    </dialog>
  );
}
