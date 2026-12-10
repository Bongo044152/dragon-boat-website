import { useEffect, useState } from 'react';
import { VideoPicker } from '../components/VideoPicker';

type Job = { id: string; status: string; video_url?: string };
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
  const active = job?.status === 'queued' || job?.status === 'processing';
  const state = job && jobStates[job.status];
  const resultUrl = job?.status === 'succeeded' ? job.video_url : undefined;

  useEffect(() => {
    if (!job || !['queued', 'processing'].includes(job.status)) return;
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
      } catch {
        if (!controller.signal.aborted) {
          setStatusError('暫時無法查詢狀態，將自動重試。');
          setJob({ ...job });
        }
      }
    }, 2000);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [job]);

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
        headers: { 'Content-Type': 'video/mp4' },
        body: inputFile,
      });
      if (response.status === 413) throw new Error('影片超過伺服器的上傳大小限制。');
      const job = await response.json();
      if (!response.ok) throw new Error(typeof job.detail === 'string' ? job.detail : '上傳失敗。');
      if (!['awaiting_model', 'queued'].includes(job.status) || typeof job.id !== 'string') throw new Error('無法確認上傳結果。');
      setJob(job);
      setConfirmed(true);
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
      <section className="panel" aria-labelledby="input-heading">
        <div className="section-heading">
          <h2 id="input-heading">影片分析</h2>
          <div className="submit-row">
            <button type="button" className="button button-primary" disabled={!inputFile || (confirmed && job?.status !== 'failed') || uploading} onClick={() => void upload()}>
              {uploading ? '上傳與檢查中…' : job?.status === 'failed' ? '重新上傳' : '上傳影片'}
            </button>
          </div>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <VideoPicker file={inputFile} confirmed={confirmed} disabled={uploading} onSelect={(file) => {
          setInputFile(file);
          setConfirmed(false);
          setJob(null);
          setStatusError('');
          setLastChecked(null);
          setError('');
        }}>
          {resultUrl ? (
            <video className="video-preview" aria-label="船槳軌跡影片" controls playsInline preload="metadata" src={resultUrl} />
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
    </main>
  );
}
