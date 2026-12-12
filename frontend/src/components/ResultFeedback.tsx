import { useId, useRef, useState } from 'react';

const ratings = [1, 2, 3, 4, 5];
const feedbackTags = ['軌跡清楚', '端點準確', '船槳畫歪', '漏抓', '繪製錯誤', '其他'];
// The API accepts six tags. Keep one slot for the exact star rating.
const maxSelectedTags = 5;

export function ResultFeedback({ id, token, file }: { id: string; token: string; file: File }) {
  const [rating, setRating] = useState(0);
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
    if (!rating || pending || donated) return;
    setPending(true);
    setMessage('');
    const headers = { Authorization: `Bearer ${token}` };
    let feedbackSaved = sent;
    try {
      if (!sent) {
        const feedback = await fetch(`/api/jobs/${id}/feedback`, {
          method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ vote: rating >= 4 ? 'up' : 'down', tags: [
            ...tags, `評分：${rating} 星`,
          ], reason }),
        });
        if (feedback.status === 404) throw new Error('這次分析已結束，無法送出反饋。請重新上傳影片。');
        if (!feedback.ok) {
          const detail = feedback.status === 410 || feedback.status === 503
            ? (await feedback.json().catch(() => null))?.detail : null;
          throw new Error(detail || '反饋未能儲存，請再試一次。');
        }
        feedbackSaved = true;
        setSent(true);
      }
      if (donate) {
        setPercent(0);
        // fetch 沒有上傳進度事件，所以用 XMLHttpRequest。
        await new Promise<void>((resolve, reject) => {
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
        setMessage('反饋和自願提供的影片都已收到。');
      } else {
        setMessage('反饋已收到。此次未提供訓練影片。');
      }
    } catch (error) {
      const reason = error instanceof Error && !(error instanceof TypeError) ? error.message : '連線中斷，請再試一次。';
      setMessage(feedbackSaved ? `反饋已收到。${reason}` : reason);
    } finally {
      setPending(false);
      setPercent(null);
    }
  }

  return (
    <>
      <button type="button" className="button button-primary feedback-launcher" aria-haspopup="dialog" aria-controls={dialogId}
        onClick={() => dialog.current?.showModal()}>{sent ? '查看反饋' : '提供反饋'}</button>
      <dialog ref={dialog} id={dialogId} className="app-dialog result-feedback" aria-labelledby={dialogTitle}>
        <header className="feedback-dialog-header">
          <h2 id={dialogTitle}>分析反饋</h2>
          <button type="button" className="button button-outline" onClick={() => dialog.current?.close()}>關閉</button>
        </header>
        <fieldset disabled={pending || sent} aria-label="反饋內容">
          <fieldset className="feedback-rating">
            <legend>評分</legend>
            <div className="feedback-stars">
              {ratings.map(stars => (
                <label key={stars} className="feedback-star">
                  <input type="radio" name={ratingName} aria-label={`${stars} 星`} checked={rating === stars}
                    onChange={() => setRating(stars)} />
                  <span aria-hidden="true" className={stars <= rating ? 'is-filled' : undefined}>{stars <= rating ? '★' : '☆'}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {rating > 0 && (
            <>
              <fieldset className="feedback-tags">
                <legend>標籤（選填，最多 {maxSelectedTags} 個）</legend>
                {feedbackTags.map((tag) => (
                  <label key={tag}>
                    <input type="checkbox" checked={tags.includes(tag)} disabled={!tags.includes(tag) && tags.length >= maxSelectedTags} onChange={(event) => {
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
        {rating > 0 && !donated && (
          <div className="feedback-actions">
            {!sent && <button className="button button-primary" type="button" disabled={pending} onClick={() => void send(false)}>只送出反饋</button>}
            <button className="button button-outline" type="button" disabled={pending} aria-haspopup="dialog" onClick={() => consent.current?.showModal()}>
              {sent ? '同意提供影片' : '送出反饋並提供影片'}
            </button>
          </div>
        )}
        {percent !== null && <progress aria-label="影片上傳進度" value={percent} max={100} />}
        <p role="status">
          {!pending ? message : percent === null ? '處理中…'
            : percent < 100 ? `正在上傳影片… ${percent}%` : '上傳完成，伺服器正在檢查影片…'}
        </p>
      </dialog>
      <dialog ref={consent} className="app-dialog" aria-labelledby={consentTitle} aria-describedby={consentDetails}>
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
