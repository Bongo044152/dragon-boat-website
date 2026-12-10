import { useState } from 'react';

const tagOptions = ['軌跡清楚', '端點準確', '漏抓船槳', '端點偏移', '殘影不清楚', '其他'];

export function ResultFeedback({ jobId }: { jobId: string }) {
  const [vote, setVote] = useState<'up' | 'down' | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');

  return (
    <form className="result-feedback" onSubmit={async (event) => {
      event.preventDefault();
      if (!vote || pending) return;
      setPending(true);
      setMessage('');
      try {
        const response = await fetch(`/api/jobs/${jobId}/feedback`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ vote, tags, reason }),
        });
        if (!response.ok) throw new Error();
        setMessage('反饋已儲存。');
      } catch {
        setMessage('無法儲存反饋，請稍後再試。');
      } finally {
        setPending(false);
      }
    }}>
      <fieldset disabled={pending}>
        <legend>分析反饋</legend>
        <div className="feedback-vote" role="group" aria-label="評價">
          <button className="button button-outline" type="button" aria-pressed={vote === 'up'} onClick={() => { setVote('up'); setMessage(''); }}>讚</button>
          <button className="button button-outline" type="button" aria-pressed={vote === 'down'} onClick={() => { setVote('down'); setMessage(''); }}>倒讚</button>
        </div>
        <fieldset className="feedback-tags">
          <legend>標籤（可複選）</legend>
          {tagOptions.map((tag) => (
            <label key={tag}>
              <input type="checkbox" checked={tags.includes(tag)} onChange={(event) => {
                setTags(event.currentTarget.checked ? [...tags, tag] : tags.filter((selected) => selected !== tag));
                setMessage('');
              }} /> {tag}
            </label>
          ))}
        </fieldset>
        <label className="feedback-reason">補充理由
          <textarea value={reason} maxLength={1000} rows={3} onChange={(event) => { setReason(event.currentTarget.value); setMessage(''); }} />
        </label>
        <button className="button button-primary" type="submit" disabled={!vote || pending}>{pending ? '儲存中…' : '送出反饋'}</button>
      </fieldset>
      <p role="status">{message}</p>
    </form>
  );
}
