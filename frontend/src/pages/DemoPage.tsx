import { useEffect, useRef, useState } from 'react';
import { VideoPicker } from '../components/VideoPicker';
import { ResultPlayer, type PaddleResult } from '../components/ResultPlayer';
import { ResultFeedback } from '../components/ResultFeedback';

type JobStatus = 'queued' | 'processing' | 'succeeded' | 'failed';
type Job = { id: string; token: string; status: JobStatus };
type StatusUpdate = {
  status: JobStatus;
  ahead: number | null;
  phase: 'preparing' | 'inference' | 'finalizing' | null;
  progress: { processed: number; total: number } | null;
  result: PaddleResult | null;
};
const MAX_BYTES = 512 * 1024 * 1024;

function uploadVideo(file: File, report: (percent: number) => void, request: XMLHttpRequest) {
  return new Promise<Job>((resolve, reject) => {
    request.open('POST', '/api/jobs');
    request.setRequestHeader('Content-Type', 'video/mp4');
    request.responseType = 'json';
    request.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        report(Math.floor(event.loaded * 100 / event.total));
      }
    };
    request.upload.onload = () => report(100);
    request.onload = () => {
      const response = request.response;
      if (request.status === 201 && response?.id && response?.token) {
        resolve(response as Job);
      } else {
        reject(new Error(typeof response?.detail === 'string' ? response.detail : '影片上傳失敗。'));
      }
    };
    request.onerror = () => reject(new Error('無法完成上傳，請確認連線後再試一次。'));
    request.onabort = () => reject(new DOMException('', 'AbortError'));
    request.send(file);
  });
}

export function DemoPage() {
  const [file, setFile] = useState<File | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [result, setResult] = useState<PaddleResult | null>(null);
  const [uploadPercent, setUploadPercent] = useState<number | null>(null);
  const [analysis, setAnalysis] = useState<Pick<StatusUpdate, 'ahead' | 'phase' | 'progress'> | null>(null);
  const [error, setError] = useState('');
  const [statusError, setStatusError] = useState('');
  const id = job?.id;
  const token = job?.token;
  const uploading = uploadPercent !== null;
  const uploadRequest = useRef<XMLHttpRequest | null>(null);
  const hasResult = result !== null;
  const active = job?.status === 'queued' || job?.status === 'processing';

  useEffect(() => {
    if (!id || !token || (!active && !hasResult)) return;
    const controller = new AbortController();
    const headers = { Authorization: `Bearer ${token}` };
    let timer: number;

    const update = async () => {
      try {
        const response = await fetch(`/api/jobs/${id}?include_result=${!hasResult}`, {
          headers,
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        });
        if (controller.signal.aborted) return;
        if (response.status === 404) {
          if (!hasResult) setJob(null);
          setError(hasResult ? '這次分析已結束，仍可觀看本機預覽。' : '分析已結束，請重新上傳。');
          return;
        }
        if (!response.ok) throw new Error();
        const data: StatusUpdate = await response.json();
        if (controller.signal.aborted) return;
        setStatusError('');
        setAnalysis({ ahead: data.ahead, phase: data.phase, progress: data.progress });
        setJob((current) => current ? { ...current, status: data.status } : current);
        if (data.status === 'failed') {
          setError('分析失敗，請重新上傳或更換影片。');
          return;
        }
        if (!hasResult && data.result) {
          setResult(data.result);
          return;
        }
      } catch {
        if (controller.signal.aborted) return;
        if (!hasResult) setStatusError('暫時無法確認分析狀態，將自動重試。');
      }
      timer = window.setTimeout(update, hasResult ? 12000 : 2000);
    };

    timer = window.setTimeout(update, hasResult ? 12000 : 2000);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [id, token, active, hasResult]);

  useEffect(() => {
    if (!id || !token) return;
    const abandon = (event: PageTransitionEvent) => {
      if (event.persisted) return;
      void fetch(`/api/jobs/${id}`, {
        method: 'DELETE', headers: { Authorization: `Bearer ${token}` }, keepalive: true,
      }).catch(() => {});
    };
    window.addEventListener('pagehide', abandon);
    return () => window.removeEventListener('pagehide', abandon);
  }, [id, token]);

  function clearJob() {
    if (job) {
      void fetch(`/api/jobs/${job.id}`, {
        method: 'DELETE', headers: { Authorization: `Bearer ${job.token}` },
      }).catch(() => {});
    }
    setJob(null);
    setResult(null);
    setAnalysis(null);
    setStatusError('');
    setError('');
  }

  async function upload() {
    if (!file || uploading || active) return;
    if (file.size > MAX_BYTES) {
      setError('影片超過 512 MiB，請選擇較小的檔案。');
      return;
    }
    clearJob();
    setUploadPercent(0);
    const request = new XMLHttpRequest();
    uploadRequest.current = request;
    try {
      setJob(await uploadVideo(file, setUploadPercent, request));
    } catch (reason) {
      if (reason instanceof DOMException && reason.name === 'AbortError') return;
      setError(reason instanceof Error && !(reason instanceof TypeError || reason instanceof SyntaxError)
        ? reason.message : '無法完成上傳，請確認連線後再試一次。');
    } finally {
      uploadRequest.current = null;
      setUploadPercent(null);
    }
  }

  const progress = job?.status === 'processing' ? analysis?.progress : null;
  const progressPercent = progress ? Math.floor(progress.processed * 100 / progress.total) : null;
  const analysisLabel = job?.status === 'queued' ? (analysis?.ahead ? `排隊中，前面還有 ${analysis.ahead} 人` : '排隊中')
    : analysis?.phase === 'preparing' ? '準備影片…'
    : analysis?.phase === 'finalizing' ? '推論完成，正在整理結果…' : '推論中…';

  return (
    <main className="shell workspace">
      <h1>室內龍舟划槳 Demo</h1>
      <div className={result && file ? "analysis-layout analysis-layout-result" : "analysis-layout"}>
        <section className="panel analysis-panel" aria-labelledby="input-heading">
          <h2 id="input-heading">影片分析</h2>
          {error && <p className="error" role="alert">{error}</p>}
          <VideoPicker file={file} confirmed={!!job} disabled={uploading} onSelect={(next) => {
            clearJob();
            setFile(next);
          }}>
            {result && file ? <ResultPlayer file={file} result={result} feedback={job && <ResultFeedback id={job.id} token={job.token} file={file} />} /> : active && (
              <div className="job-status" role="status">
                <strong className="job-status-title">{analysisLabel}</strong>
                {progress ? (
                  <>
                    <progress aria-label="推論進度" value={progress.processed} max={progress.total} />
                    <p>{progressPercent}%（{progress.processed}／{progress.total} 幀）</p>
                  </>
                ) : <progress aria-label={analysisLabel} />}
                {statusError && <p className="job-status-warning">{statusError}</p>}
              </div>
            )}
          </VideoPicker>
          {uploadPercent !== null && (
            <div className="job-status" role="status">
              <strong className="job-status-title">
                {uploadPercent === 100 ? '上傳完成，伺服器正在檢查影片…' : '正在上傳影片…'}
              </strong>
              <progress aria-label="影片上傳進度" value={uploadPercent} max={100} />
              <p>{uploadPercent}%</p>
              {uploadPercent < 100 && (
                <button type="button" className="button button-outline" onClick={() => uploadRequest.current?.abort()}>取消上傳</button>
              )}
            </div>
          )}
        </section>
        {!(result && file) && <aside className="panel analysis-sidebar" aria-label="影片操作">
              <p>影片在排隊及分析期間暫存在伺服器，分析結束或取消後清除。關閉此頁後需重新選片。</p>
              {active ? (
                <button type="button" className="button button-outline" onClick={clearJob}>取消分析</button>
              ) : (
                <button type="button" className="button button-primary" disabled={!file || uploading} onClick={() => void upload()}>
                  {uploading ? '上傳與檢查中…' : '上傳並分析'}
                </button>
              )}
        </aside>}
      </div>
    </main>
  );
}
