import { useEffect, useState } from 'react';

type HistoryItem = { id: string; status: string; filename: string | null; created_at: string | null };
type HistoryPage = { items: HistoryItem[]; has_more: boolean };

const pageSize = 20;
const labels: Record<string, string> = {
  awaiting_model: '已收件', queued: '排隊中', processing: '分析中', failed: '分析失敗', succeeded: '已完成',
};

export function JobHistory({ selected, status, version, disabled, onSelect }: {
  selected: string;
  status?: string;
  version: number;
  disabled: boolean;
  onSelect: (id: string) => void;
}) {
  const [offset, setOffset] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [history, setHistory] = useState<HistoryPage | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setHistory(null);
    setError(false);
    void (async () => {
      try {
        const response = await fetch(`/api/jobs?limit=${pageSize}&offset=${offset}`, { signal: controller.signal });
        if (response.status === 401) {
          window.location.reload();
          return;
        }
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!controller.signal.aborted) setHistory(data);
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    })();
    return () => controller.abort();
  }, [offset, refresh, version]);

  const items = history?.items ?? [];
  return (
    <div className="job-history">
      <label>
        推論紀錄
        <select value={items.some((item) => item.id === selected) ? selected : ''}
          disabled={disabled || !items.length}
          onChange={(event) => { if (event.currentTarget.value) onSelect(event.currentTarget.value); }}>
          <option value="" disabled>{error ? '無法載入紀錄' : !history ? '載入中…' : items.length ? '選擇一筆紀錄' : '目前沒有紀錄'}</option>
          {items.map((item) => {
            const date = item.created_at ? new Date(item.created_at).toLocaleString('zh-TW', { hour12: false }) : '';
            const jobStatus = item.id === selected ? status ?? item.status : item.status;
            return <option key={item.id} value={item.id}>{[item.filename || `影片 ${item.id.slice(0, 8)}`, date, labels[jobStatus]].filter(Boolean).join(' · ')}</option>;
          })}
        </select>
      </label>
      <button type="button" className="button button-outline" disabled={disabled} onClick={() => setRefresh((version) => version + 1)}>重新載入紀錄</button>
      {(offset > 0 || history?.has_more) && (
        <div className="job-history-pages">
          <button type="button" className="button button-outline" disabled={disabled || offset === 0} onClick={() => setOffset(offset - pageSize)}>較新</button>
          <button type="button" className="button button-outline" disabled={disabled || !history?.has_more} onClick={() => setOffset(offset + pageSize)}>較舊</button>
        </div>
      )}
    </div>
  );
}
