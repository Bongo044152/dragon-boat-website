import { useId, type RefObject } from 'react';
import { onBackdrop } from './backdrop';

// 內容要和後端實際行為一致：保留時間在 backend/app/jobs.py，回饋與影片在 main.py，通知在 notify.py。
const items: [string, string][] = [
  ['上傳什麼', '裁剪、調速與壓縮在你的瀏覽器完成，上傳的是處理後的版本；沒做任何處理時就是原檔。'],
  ['怎麼分析', '影片在專案團隊的伺服器上由模型分析，只回傳槳的座標；槳影與匯出影片在你的瀏覽器產生。'],
  ['暫存多久', '分析失敗或取消會立即刪除。分析成功後暫時保留上傳的影片，關閉頁面或更換影片即刪除，否則稍後自動清除。'],
  ['回饋', '讚／倒讚、標籤與留言會長期保存，用來改進網站，部分內容會通知到團隊的 Discord 頻道。'],
  ['提供影片', '只有你在回饋中按「同意並上傳」，團隊才會保留影片用於訓練模型。保留沒有到期時間。'],
  ['系統紀錄', '記錄每次分析的結果、處理耗時、幀數與時間。網路位址只用來限制同時分析的數量，網站不會寫進紀錄。'],
  ['你的瀏覽器', '主題、看過的說明和「記住目前設定」的內容只存在你的瀏覽器。'],
  ['刪除資料', '目前無法自行刪除已送出的回饋或影片，需要請聯絡專案團隊。'],
];

type DialogRef = RefObject<HTMLDialogElement | null>;

// 連結會放在各步驟的按鈕旁邊、隨步驟換掉；彈窗獨立放一份，切換步驟時不會自己關掉
export function DataNoticeLink({ dialog }: { dialog: DialogRef }) {
  return (
    <div className="upload-note data-notice">
      <button type="button" className="link" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>查看你的資料怎麼處理</button>
    </div>
  );
}

export function DataNoticeDialog({ dialog }: { dialog: DialogRef }) {
  const title = useId();
  const close = () => dialog.current?.close();
  return (
      <dialog ref={dialog} {...onBackdrop(close)} className="app-dialog data-dialog" aria-labelledby={title}>
        <header>
          <h2 id={title}>你的資料怎麼處理</h2>
          <button type="button" className="button button-outline" onClick={close}>關閉</button>
        </header>
        <dl>
          {items.map(([term, detail]) => <div key={term}><dt>{term}</dt><dd>{detail}</dd></div>)}
        </dl>
      </dialog>
  );
}
