import { useEffect, useRef, useState } from 'react';
import { VideoPicker } from '../components/VideoPicker';
import { WelcomeDialog } from '../components/WelcomeDialog';
import { ModelNews } from '../components/ModelNews';
import { ThemeToggle } from '../components/ThemeToggle';
import { ResultPlayer, type PaddleResult } from '../components/ResultPlayer';
import { ResultFeedback } from '../components/ResultFeedback';
import { inspectVideo, MAX_UPLOAD_BYTES } from '../components/uploadMedia';
import type { CompressMessage } from '../components/compressWorker';
import { openCloud, useTicket, type CloudWindow } from '../components/cloud';
import { SmoothProgress } from '../components/SmoothProgress';
import { ErrorCard } from '../components/ErrorCard';

type JobStatus = 'queued' | 'processing' | 'succeeded' | 'failed';
type Job = { id: string; token: string; status: JobStatus };
type StatusUpdate = {
  status: JobStatus;
  ahead: number | null;
  phase: 'preparing' | 'inference' | 'finalizing' | null;
  progress: { processed: number; total: number } | null;
  result: PaddleResult | null;
};
type CheckedVideo = { file: File; details: Awaited<ReturnType<typeof inspectVideo>> };

function WaitingTitle({ label, animate = true, repeat = false }: { label: string; animate?: boolean; repeat?: boolean }) {
  return (
    <strong className="job-status-title">
      {animate ? <>
        <span className="job-status-readable">{label}</span>
        <span className={repeat ? 'job-status-wave job-status-wave-repeat' : 'job-status-wave'} aria-hidden="true" key={label}>
          {Array.from(label, (character, index) => (
            <span key={index} style={{ animationDelay: `${Math.min(index, 16) * 35}ms` }}>{character}</span>
          ))}
        </span>
      </> : label}
    </strong>
  );
}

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
  const ticket = useTicket();
  const [file, setFile] = useState<File | null>(null);
  const [checked, setChecked] = useState<CheckedVideo | null>(null);
  const [inspectionError, setInspectionError] = useState('');
  const [compression, setCompression] = useState<number | null>(null);
  const compressor = useRef<Worker | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [result, setResult] = useState<PaddleResult | null>(null);
  const [videoSaved, setVideoSaved] = useState(false);
  const [pendingPick, setPendingPick] = useState<(() => void) | null>(null);
  const [uploadPercent, setUploadPercent] = useState<number | null>(null);
  const [analysis, setAnalysis] = useState<Pick<StatusUpdate, 'ahead' | 'phase' | 'progress'> | null>(null);
  const [error, setError] = useState('');
  const [statusError, setStatusError] = useState('');
  const guide = useRef<HTMLDialogElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const id = job?.id;
  const token = job?.token;
  const uploading = uploadPercent !== null;
  const uploadRequest = useRef<XMLHttpRequest | null>(null);
  const hasResult = result !== null;
  const active = job?.status === 'queued' || job?.status === 'processing';
  const details = checked?.file === file ? checked.details : null;
  const canUpload = !!details && !details.needsConversion;
  const shouldWarn = hasResult && !videoSaved;

  useEffect(() => {
    if (!shouldWarn) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [shouldWarn]);

  function requestPick(pick: () => void) {
    if (shouldWarn) setPendingPick(() => pick);
    else pick();
  }

  // 左上角回主頁。上傳、轉檔、分析中本來就在主頁，不動作，避免誤點取消工作。
  function goHome() {
    if (uploading || compression !== null || (active && !hasResult)) return;
    requestPick(() => {
      clearJob();
      setFile(null);
      setChecked(null);
      setInspectionError('');
      window.scrollTo(0, 0);
    });
  }

  useEffect(() => {
    if (!file) return;
    let current = true;
    void inspectVideo(file).then(details => {
      if (current) setChecked({ file, details });
    }).catch(reason => {
      if (current) setInspectionError(reason instanceof Error ? reason.message : '無法讀取影片。');
    });
    return () => { current = false; };
  }, [file]);

  useEffect(() => () => { compressor.current?.terminate(); }, []);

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
          setError(hasResult ? '這次分析已結束，仍可播放你選的影片。' : '分析已結束，請重新上傳。');
          return;
        }
        // 410：被後台打斷；503：維護中。兩者都附上給使用者看的原因
        if (response.status === 410 || response.status === 503) {
          const detail = (await response.json().catch(() => null))?.detail;
          if (controller.signal.aborted) return;
          if (typeof detail === 'string') {
            if (!hasResult) setJob(null);
            setStatusError('');
            setError(hasResult ? `${detail}仍可播放你選的影片。` : detail);
            return;
          }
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
    setVideoSaved(false);
    setPendingPick(null);
    setAnalysis(null);
    setStatusError('');
    setError('');
  }

  async function upload() {
    if (!file || !canUpload || uploading || active || compressor.current) return;
    if (file.size > MAX_UPLOAD_BYTES) {
      setError('影片超過 512 MiB，請選擇較小的檔案。');
      return;
    }
    // 開著的選片視窗之後送來的影片會蓋掉這次分析
    picker.current?.close();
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

  function cancelCompression() {
    compressor.current?.terminate();
    compressor.current = null;
    setCompression(null);
  }

  function compress() {
    if (!file || !details?.needsConversion || compressor.current) return;
    setError('');
    const worker = new Worker(new URL('../components/compressWorker.ts', import.meta.url), { type: 'module' });
    compressor.current = worker;
    setCompression(0);
    worker.onerror = () => {
      if (compressor.current !== worker) return;
      cancelCompression();
      setError('無法啟動轉檔，請先將影片匯出為 H.264 MP4。');
    };
    worker.onmessage = ({ data }: MessageEvent<CompressMessage>) => {
      if (compressor.current !== worker) return;
      if ('percent' in data) {
        setCompression(data.percent);
        return;
      }
      cancelCompression();
      if ('error' in data) {
        setError(data.error);
      } else if (data.video.size > MAX_UPLOAD_BYTES) {
        setError('轉檔後仍超過 512 MiB，請先裁短影片。');
      } else {
        setChecked(null);
        setInspectionError('');
        setFile(new File([data.video], file.name.replace(/\.[^.]+$/, '') + '-H264.mp4', { type: 'video/mp4' }));
      }
    };
    worker.postMessage({ file, width: details.targetWidth, height: details.targetHeight });
  }

  // 雲端已經把影片送進排隊，這裡只接手同一筆分析
  const takeCloudJob = useRef<(file: File, id: string, token: string) => void>(() => {});
  const takenJob = useRef('');
  takeCloudJob.current = (picked, pickedId, pickedToken) => {
    // 雲端重送同一筆時，不能把正在用的分析當舊的刪掉
    if (takenJob.current === pickedId) return;
    takenJob.current = pickedId;
    uploadRequest.current?.abort();
    cancelCompression();
    clearJob();
    setChecked(null);
    setInspectionError('');
    setFile(picked);
    setJob({ id: pickedId, token: pickedToken, status: 'queued' });
  };
  const picker = useRef<CloudWindow | null>(null);
  useEffect(() => () => picker.current?.close(), []);

  function pickFromCloud() {
    const win = openCloud('/site/pick', (message) => {
      const picked = message.file;
      const next = message.job as { id?: unknown; token?: unknown } | undefined;
      if (message.type !== 'dc:picked' || !(picked instanceof File)
        || typeof next?.id !== 'string' || typeof next.token !== 'string') return;
      takeCloudJob.current(picked, next.id, next.token);
      win?.send({ type: 'dc:ack', v: 1 });
    }, () => {});
    picker.current = win;
    setError(win ? '' : '瀏覽器擋下了雲端視窗，請允許本站的彈出視窗後再試一次。');
  }

  const progress = job?.status === 'processing' ? analysis?.progress : null;
  const progressPercent = progress ? Math.floor(progress.processed * 100 / progress.total) : null;
  const analysisLabel = job?.status === 'queued' ? (analysis?.ahead ? `排隊中，前面還有 ${analysis.ahead} 人…` : '排隊中…')
    : analysis?.phase === 'preparing' ? '準備影片…'
    : analysis?.phase === 'finalizing' ? '分析完成，正在整理結果…' : '分析中…';

  return (
    <>
      <header className="site-header">
        <div className="site-header-inner">
          <h1 className="site-brand">
            <button type="button" className="site-home" title="回主頁" onClick={goHome}>
              <span className="site-brand-mark" aria-hidden="true" />龍舟划槳分析
            </button>
          </h1>
          <ModelNews guide={guide} />
          <div className="site-actions">
            <button type="button" className="button button-quiet" aria-haspopup="dialog" onClick={() => guide.current?.showModal()}>
              使用說明
            </button>
            {hasResult && <button type="button" className="button button-outline"
              onClick={() => requestPick(() => fileInput.current?.click())}>更換影片</button>}
            <ThemeToggle />
          </div>
        </div>
      </header>
      <WelcomeDialog dialog={guide} />
      <main className={hasResult ? 'workspace workspace-result' : 'workspace workspace-upload'}>
        <h2 id="input-heading" className="workspace-title">{hasResult ? '分析結果' : '上傳影片'}</h2>
        {!hasResult && <p className="workspace-description">上傳划槳影片，查看槳影與入出水數據。</p>}
        <section className="analysis-panel" aria-labelledby="input-heading">
          <ErrorCard message={error} />
          <VideoPicker input={fileInput} hideChooseButton={hasResult} file={file} confirmed={!!job} disabled={uploading || compression !== null}
            onRequestPick={requestPick}
            extraAction={ticket && <button type="button" className="button button-outline"
              disabled={uploading || active || compression !== null} onClick={() => requestPick(pickFromCloud)}>從雲端選擇</button>}
            processingLabel={uploading ? '上傳中' : compression !== null ? '本機轉檔中' : undefined} onSelect={(next) => {
            clearJob();
            setChecked(null);
            setInspectionError('');
            setFile(next);
          }}>
            {result && file ? <ResultPlayer file={file} result={result} videoSaved={videoSaved}
              onVideoSaved={() => setVideoSaved(true)} pendingPick={pendingPick} onDismissReminder={() => setPendingPick(null)}
              feedback={job && <ResultFeedback id={job.id} token={job.token} file={file} />} /> : active && (
              <div className="job-status" role="status">
                <WaitingTitle label={analysisLabel} animate={!statusError} repeat={!!progress && analysis?.phase === 'inference'} />
                {progress ? (
                  <>
                    <SmoothProgress label="分析進度" value={progress.processed} max={progress.total} />
                    <p>{progressPercent}%（{progress.processed}／{progress.total} 幀）</p>
                  </>
                ) : <progress aria-label={analysisLabel} />}
                {statusError && <p className="job-status-warning">{statusError}</p>}
              </div>
            )}
          </VideoPicker>
          {file && !job && !uploading && (
            <div role="status">
              <ErrorCard message={inspectionError} />
              {!inspectionError && !details && <p>正在檢查影片規格…</p>}
              {details?.needsConversion && compression === null && (
                <p>原始影片 {details.width}×{details.height}，轉檔後為 {details.targetWidth}×{details.targetHeight} 的 H.264 MP4。</p>
              )}
              {compression !== null && (
                <div className="job-status">
                  <WaitingTitle label="正在本機轉檔…" />
                  <p>{compression}%</p>
                  <progress aria-label="影片轉檔進度" max={100} value={compression} />
                  <button type="button" className="button button-outline" onClick={cancelCompression}>取消轉檔</button>
                </div>
              )}
            </div>
          )}
          {uploadPercent !== null && (
            <div className="job-status" role="status">
              <WaitingTitle label={uploadPercent === 100 ? '上傳完成，伺服器正在檢查影片…' : '正在上傳影片…'} />
              <progress aria-label="影片上傳進度" value={uploadPercent} max={100} />
              <p>{uploadPercent}%</p>
              {uploadPercent < 100 && (
                <button type="button" className="button button-outline" onClick={() => uploadRequest.current?.abort()}>取消上傳</button>
              )}
            </div>
          )}
          {!hasResult && <div className="upload-footer">
              <p className="upload-note">分析期間影片會暫存在伺服器，結束或取消後清除。關閉此頁後需要重新選擇影片。</p>
              {active ? (
                <button type="button" className="button button-outline" onClick={clearJob}>取消分析</button>
              ) : details?.needsConversion ? (
                <button type="button" className="button button-primary" disabled={compression !== null} onClick={compress}>轉成 H.264 MP4</button>
              ) : (
                <button type="button" className="button button-primary" disabled={!canUpload || uploading} onClick={() => void upload()}>
                  {uploading ? '上傳與檢查中…' : '上傳並分析'}
                </button>
              )}
          </div>}
        </section>
        {!hasResult && <aside className="upload-guide" aria-labelledby="upload-guide-heading">
          <h3 id="upload-guide-heading">影片規格</h3>
          <dl>
            <div><dt>檔案格式</dt><dd>MP4、MOV</dd></div>
            <div><dt>畫質</dt><dd>至少 720p</dd></div>
            <div><dt>影片長度上限</dt><dd>5 分鐘</dd></div>
            <div><dt>檔案大小上限</dt><dd>512 MiB</dd></div>
          </dl>
        </aside>}
      </main>
    </>
  );
}
