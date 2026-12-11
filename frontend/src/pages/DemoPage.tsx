import { useEffect, useState } from 'react';
import { VideoPicker } from '../components/VideoPicker';
import { ResultPlayer } from '../components/ResultPlayer';
import { JobHistory } from '../components/JobHistory';

type Job = {
  id: string;
  status: string;
  video_url?: string;
  filename?: string | null;
  trail_frames?: number | null;
  can_redraw?: boolean;
  redraw_status?: 'queued' | 'processing' | 'failed' | null;
};
const jobStates: Record<string, { title: string; detail: string }> = {
  awaiting_model: { title: '影片已收件', detail: '目前未啟用模型，這支影片尚未進入分析佇列。' },
  queued: { title: '排隊中', detail: '伺服器已收到影片。輪到這支影片時，系統會自動開始分析。' },
  processing: { title: '分析中…', detail: '模型正在處理這支影片。完成後，這裡會顯示軌跡影片。' },
  failed: { title: '分析失敗', detail: '請重新上傳，或更換影片後再試。' },
  succeeded: { title: '分析完成', detail: '軌跡影片已就緒。' },
};

export function DemoPage() {
  const [inputFile, setInputFile] = useState<File | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [job, setJob] = useState<Job | null>(null);
  const [statusError, setStatusError] = useState('');
  const [lastChecked, setLastChecked] = useState<Date | null>(null);
  const [historyVersion, setHistoryVersion] = useState(0);
  const [openingHistory, setOpeningHistory] = useState(false);
  const [toolsPanel, setToolsPanel] = useState<HTMLDivElement | null>(null);
  const active = job?.status === 'queued' || job?.status === 'processing';
  const redrawing = job?.redraw_status === 'queued' || job?.redraw_status === 'processing';
  const state = job && jobStates[job.status];
  const resultUrl = job?.status === 'succeeded' ? job.video_url : undefined;

  useEffect(() => {
    if (!job || (!active && !redrawing)) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]);
        const response = await fetch(`/api/jobs/${job.id}`, { signal });
        if (response.status === 401) {
          window.location.reload();
          return;
        }
        if (!response.ok) throw new Error();
        const updated = await response.json();
        if (controller.signal.aborted) return;
        setStatusError('');
        setLastChecked(new Date());
        setJob(updated);
        if (updated.status !== job.status) setHistoryVersion((version) => version + 1);
      } catch {
        if (!controller.signal.aborted) {
          setStatusError('暫時無法查詢狀態，將自動重試。');
          setJob({ ...job });
        }
      }
    }, 2000);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [job, active, redrawing]);

  async function openHistory(id: string) {
    setOpeningHistory(true);
    setError('');
    try {
      const response = await fetch(`/api/jobs/${id}`);
      if (response.status === 401) {
        window.location.reload();
        return;
      }
      if (!response.ok) throw new Error();
      const saved = await response.json();
      setInputFile(null);
      setConfirmed(true);
      setStatusError('');
      setLastChecked(null);
      setJob(saved);
    } catch {
      setError('無法開啟這筆推論紀錄，請重新選擇。');
    } finally {
      setOpeningHistory(false);
    }
  }

  async function upload() {
    if (!inputFile || uploading || (confirmed && job?.status !== 'failed')) return;
    if (inputFile.size > 512 * 1024 * 1024) {
      setError('影片超過 512 MiB，請選擇較小的檔案。');
      return;
    }
    setUploading(true);
    setError('');
    setStatusError('');
    setLastChecked(null);
    try {
      const response = await fetch('/api/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'video/mp4', 'X-Video-Name': encodeURIComponent(inputFile.name) },
        body: inputFile,
      });
      if (response.status === 413) throw new Error('影片超過伺服器的上傳大小限制。');
      const job = await response.json();
      if (!response.ok) throw new Error(typeof job.detail === 'string' ? job.detail : '上傳失敗。');
      if (!['awaiting_model', 'queued'].includes(job.status) || typeof job.id !== 'string') throw new Error('無法確認上傳結果。');
      setJob(job);
      setConfirmed(true);
      setHistoryVersion((version) => version + 1);
    } catch (reason) {
      setError(reason instanceof Error && !(reason instanceof TypeError || reason instanceof SyntaxError)
        ? reason.message : '無法完成上傳，請確認連線後再試一次。');
    } finally {
      setUploading(false);
    }
  }

  return (
    <main className="shell workspace">
      <h1>室內龍舟划槳 Demo</h1>
      <div className="analysis-layout">
        <section className="panel analysis-panel" aria-labelledby="input-heading">
          <h2 id="input-heading">影片分析</h2>
          {error && <p className="error" role="alert">{error}</p>}
          <VideoPicker file={inputFile} uploadedName={job ? job.filename || `影片 ${job.id.slice(0, 8)}` : undefined}
            confirmed={confirmed} disabled={uploading || openingHistory} onSelect={(file) => {
            setInputFile(file);
            setConfirmed(false);
            setJob(null);
            setStatusError('');
            setLastChecked(null);
            setError('');
          }}>
            {resultUrl && job ? (
              <ResultPlayer key={job.id} jobId={job.id} src={resultUrl} controlsTarget={toolsPanel}
                trailFrames={job.trail_frames ?? null} canRedraw={job.can_redraw ?? false}
                redrawStatus={job.redraw_status} statusError={redrawing ? statusError : ''}
                onRedraw={async (frames) => {
                  const response = await fetch(`/api/jobs/${job.id}/shadow`, {
                    method: 'PUT', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ frames }),
                  });
                  if (response.status === 401) {
                    window.location.reload();
                    return;
                  }
                  const updated = await response.json();
                  if (!response.ok) throw new Error(updated.detail || '無法調整槳影。');
                  setJob((current) => current?.id === job.id ? updated : current);
                }} />
            ) : state && (
              <div className="job-status">
                <div role="status">
                  <strong className="job-status-title">{state.title}</strong>
                  <p>{state.detail}</p>
                  {statusError && <p className="job-status-warning">上方為最後已知狀態。{statusError}</p>}
                </div>
                {active && (
                  <>
                    {!statusError && <progress aria-label={state.title} />}
                    <p className="job-status-meta">
                      {statusError ? '狀態查詢暫時中斷' : '此頁會自動查詢狀態'}
                      {lastChecked && <> · 上次確認 <time dateTime={lastChecked.toISOString()}>{lastChecked.toLocaleTimeString('zh-TW', { hour12: false })}</time></>}
                    </p>
                  </>
                )}
              </div>
            )}
          </VideoPicker>
        </section>
        <aside className="panel analysis-sidebar" aria-label="影片操作">
          <JobHistory selected={job?.id ?? ''} status={job?.status} version={historyVersion}
            disabled={uploading || openingHistory} onSelect={(id) => void openHistory(id)} />
          {!resultUrl && (
            <div className="submit-row">
              <button type="button" className="button button-primary" disabled={!inputFile || (confirmed && job?.status !== 'failed') || uploading || openingHistory} onClick={() => void upload()}>
                {uploading ? '上傳與檢查中…' : job?.status === 'failed' ? '重新上傳' : '上傳影片'}
              </button>
            </div>
          )}
          <div ref={setToolsPanel} className="analysis-tools" />
        </aside>
      </div>
    </main>
  );
}
