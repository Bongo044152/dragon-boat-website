import { useEffect, useState } from 'react';
import { VideoPicker } from '../components/VideoPicker';

type Job = { id: string; status: string; video_url?: string };
const messages: Record<string, string> = {
  awaiting_model: '已收到影片。模型尚未接入，目前未執行分析。',
  queued: '已上傳，等待分析。',
  processing: '影片分析中，請稍候。',
  failed: '分析失敗。請重新上傳，或更換影片後再試。',
  succeeded: '分析結果已就緒。',
};

export function DemoPage() {
  const [inputFile, setInputFile] = useState<File | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [job, setJob] = useState<Job | null>(null);
  const [statusError, setStatusError] = useState('');

  useEffect(() => {
    if (!job || !['queued', 'processing'].includes(job.status)) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/jobs/${job.id}`, { signal: controller.signal });
        if (response.status === 401) {
          window.location.reload();
          return;
        }
        if (!response.ok) throw new Error();
        const updated = await response.json();
        setStatusError('');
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
          setError('');
        }} />
        <section className="result-section" aria-labelledby="result-heading">
          <h3 id="result-heading">分析結果</h3>
          <p role="status">{statusError || (job ? messages[job.status] : '軌跡影片會在分析完成後顯示於此。')}</p>
          {job?.video_url && <video className="video-preview" aria-label="分析結果影片" controls playsInline preload="metadata" src={job.video_url} />}
        </section>
      </section>
    </main>
  );
}
