import { useId, useRef, useState } from 'react';
import { Checkbox } from './Checkbox';
import { onBackdrop } from './backdrop';

const feedbackTags = {
  up: ['軌跡清楚', '端點準確', '追蹤穩定', '入出水時機準確', '角度容易理解', '時間軸方便回看'],
  down: ['船槳畫歪', '漏抓', '追蹤跳動', '入出水時機偏移', '角度與畫面不符', '時間軸標記錯位', '其他問題'],
};
const maxSelectedTags = 6;

export function ResultFeedback({ id, token, file }: { id: string; token: string; file: File }) {
  const [vote, setVote] = useState<'up' | 'down' | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [donated, setDonated] = useState(false);
  const [message, setMessage] = useState('');
  const [percent, setPercent] = useState<number | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const dialogId = useId();
  const dialogTitle = useId();
  const ratingName = useId();
  const consent = useRef<HTMLDialogElement>(null);
  const consentTitle = useId();
  const consentDetails = useId();

  async function send(donate: boolean) {
    if (!vote || pending || donated) return;
    setPending(true);
    setMessage('');
    const headers = { Authorization: `Bearer ${token}` };
    let feedbackSaved = sent;
    try {
      if (!sent) {
        const feedback = await fetch(`/api/jobs/${id}/feedback`, {
          method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ vote, tags, reason }),
        });
        if (feedback.status === 404) throw new Error('這次分析已結束，無法送出回饋。請重新上傳影片。');
        if (!feedback.ok) {
          const detail = feedback.status === 410 || feedback.status === 503
            ? (await feedback.json().catch(() => null))?.detail : null;
          throw new Error(detail || '回饋未能儲存，請再試一次。');
        }
        feedbackSaved = true;
        setSent(true);
      }
      if (donate) {
        // 伺服器分析完會暫存影片一段時間，還在就不用重傳；回 404 代表已清掉
        const retained = await fetch(`/api/jobs/${id}/donation/retained`, {
          method: 'POST', headers: { ...headers, 'X-Donate-Video': 'yes' },
        });
        if (!retained.ok && retained.status !== 404) {
          throw new Error((await retained.json().catch(() => null))?.detail || '影片未能儲存。');
        }
        if (!retained.ok) setPercent(0);
        // fetch 沒有上傳進度事件，所以用 XMLHttpRequest。
        if (!retained.ok) await new Promise<void>((resolve, reject) => {
          const request = new XMLHttpRequest();
          request.open('POST', `/api/jobs/${id}/donation`);
          request.setRequestHeader('Authorization', headers.Authorization);
          request.setRequestHeader('Content-Type', 'video/mp4');
          request.setRequestHeader('X-Donate-Video', 'yes');
          request.responseType = 'json';
          request.upload.onprogress = (event) => {
            if (event.lengthComputable) setPercent(Math.floor(event.loaded * 100 / event.total));
          };
          request.onload = () => request.status === 204
            ? resolve() : reject(new Error(request.response?.detail || '影片未能儲存。'));
          request.onerror = () => reject(new TypeError());
          request.send(file);
        });
        setDonated(true);
        setMessage('回饋和自願提供的影片都已收到。');
      } else {
        setMessage('回饋已收到。此次未提供訓練影片。');
      }
    } catch (error) {
      const reason = error instanceof Error && !(error instanceof TypeError) ? error.message : '連線中斷，請再試一次。';
      setMessage(feedbackSaved ? `回饋已收到。${reason}` : reason);
    } finally {
      setPending(false);
      setPercent(null);
    }
  }

  return (
    <>
      <button type="button" className="button button-outline feedback-launcher" aria-haspopup="dialog" aria-controls={dialogId}
        onClick={() => dialog.current?.showModal()}>{sent ? '查看回饋' : '提供回饋'}</button>
      <dialog ref={dialog} id={dialogId} className="app-dialog result-feedback" aria-labelledby={dialogTitle}
        {...onBackdrop(element => element.close())}>
        <header className="feedback-dialog-header">
          <h2 id={dialogTitle}>分析回饋</h2>
          <button type="button" className="button button-outline" onClick={() => dialog.current?.close()}>關閉</button>
        </header>
        <fieldset disabled={pending || sent} aria-label="回饋內容">
          <fieldset>
            <legend>這次的分析結果如何？</legend>
            <div className="feedback-votes">
              {(['up', 'down'] as const).map(choice => (
                <label key={choice} className="feedback-vote">
                  <input type="radio" name={ratingName} checked={vote === choice}
                    onChange={() => { setVote(choice); setTags([]); }} />
                  <span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path transform={choice === 'up' ? undefined : 'rotate(180 12 12)'} d="M7 10v11H4a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1h3zm0 0 4-7a2.5 2.5 0 0 1 2.5 2.5V9h5.2a2 2 0 0 1 2 2.3l-1.2 8a2 2 0 0 1-2 1.7H7" />
                  </svg>{choice === 'up' ? '讚' : '倒讚'}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {vote && (
            <>
              <fieldset className="feedback-tags">
                <legend>標籤（選填，最多 {maxSelectedTags} 個）</legend>
                {feedbackTags[vote].map((tag) => (
                  <label key={tag}>
                    <Checkbox checked={tags.includes(tag)} disabled={!tags.includes(tag) && tags.length >= maxSelectedTags} onChange={(event) => {
                      setTags(event.currentTarget.checked ? [...tags, tag] : tags.filter((selected) => selected !== tag));
                    }} /> {tag}
                  </label>
                ))}
              </fieldset>
              <label className="feedback-reason">留言（選填）
                <textarea value={reason} maxLength={1000} rows={3} onChange={(event) => setReason(event.currentTarget.value)} />
              </label>
            </>
          )}
        </fieldset>
        {vote && !donated && (
          <div className="feedback-actions">
            {!sent && <button className="button button-primary" type="button" disabled={pending} onClick={() => void send(false)}>只送出回饋</button>}
            <button className="button button-outline" type="button" disabled={pending} aria-haspopup="dialog" onClick={() => consent.current?.showModal()}>
              {sent ? '同意提供影片' : '送出回饋並提供影片'}
            </button>
          </div>
        )}
        {pending && (percent !== null && percent < 100
          ? <progress aria-label="影片上傳進度" value={percent} max={100} />
          : <progress aria-label="處理中" />)}
        <p role="status">
          {!pending ? message : percent === null ? '處理中…'
            : percent < 100 ? `正在上傳影片… ${percent}%` : '上傳完成，伺服器正在檢查影片…'}
        </p>
      </dialog>
      <dialog ref={consent} {...onBackdrop(element => element.close())} className="app-dialog" aria-labelledby={consentTitle} aria-describedby={consentDetails}>
        <h2 id={consentTitle}>同意提供影片？</h2>
        <p id={consentDetails}>這支原始影片會另行上傳並保留，供團隊改善及訓練模型。</p>
        <form method="dialog" className="dialog-actions">
          <button type="submit" className="button button-outline">取消</button>
          <button type="button" className="button button-primary" onClick={() => {
            consent.current?.close();
            void send(true);
          }}>同意並上傳</button>
        </form>
      </dialog>
    </>
  );
}
