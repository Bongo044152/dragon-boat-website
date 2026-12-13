import { useEffect, useId, useState, type RefObject } from 'react';

const hiddenUntilKey = 'dragon-welcome-hidden-until';
const sevenDays = 7 * 24 * 60 * 60 * 1000;

export function WelcomeDialog({ dialog }: { dialog: RefObject<HTMLDialogElement | null> }) {
  const titleId = useId();
  const detailsId = useId();
  const [secondsLeft, setSecondsLeft] = useState(0);

  useEffect(() => {
    try {
      if (Number(window.localStorage.getItem(hiddenUntilKey)) > Date.now()) return;
    } catch {
      // Show the guide when the browser blocks access to storage.
    }
    setSecondsLeft(2);
    dialog.current?.showModal();
    const halfway = window.setTimeout(() => setSecondsLeft(1), 1000);
    const ready = window.setTimeout(() => setSecondsLeft(0), 2000);
    return () => {
      window.clearTimeout(halfway);
      window.clearTimeout(ready);
    };
  }, [dialog]);

  return (
    <dialog ref={dialog} className="app-dialog welcome-dialog" aria-labelledby={titleId} aria-describedby={detailsId}>
      <h2 id={titleId}>歡迎使用龍舟划槳分析</h2>
      <div id={detailsId}>
        <p>選一支 MP4 或 MOV，按「上傳並分析」。完成後可播放槳影、查看入出水數據，並下載槳影影片。</p>
        <p>離開或更換影片前請先下載要保留的結果，否則將會遺失。</p>
        <p>使用本服務即意味著您上傳的影片會經由我們的模型進行推論。</p>
        <p>若覺得使用體驗不錯，或是哪裡有缺陷也歡迎進行意見反饋，同時在反饋時可以選擇是否提供團隊影片保留的權利進行訓練之用途。</p>
      </div>
      <form method="dialog" onSubmit={(event) => {
        if (secondsLeft > 0) {
          event.preventDefault();
          return;
        }
        if (!new FormData(event.currentTarget).has('hideWelcome')) return;
        try {
          window.localStorage.setItem(hiddenUntilKey, String(Date.now() + sevenDays));
        } catch {
          // Close the guide even when the browser blocks storage.
        }
      }}>
        <label className="welcome-option"><input type="checkbox" name="hideWelcome" /> 七天內不再顯示</label>
        <button type="submit" className="button button-primary welcome-start" disabled={secondsLeft > 0}>
          <span className="welcome-countdown" aria-hidden="true">
            {secondsLeft > 0 && <><span className="welcome-stopwatch" data-seconds={secondsLeft} />{secondsLeft}</>}
          </span>
          開始使用
        </button>
      </form>
    </dialog>
  );
}
