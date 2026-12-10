import { useEffect, useId, useRef, useState } from 'react';

type VideoPickerProps = {
  file: File | null;
  confirmed: boolean;
  disabled?: boolean;
  onSelect: (file: File | null) => void;
};

export function VideoPicker({ file, confirmed, disabled, onSelect }: VideoPickerProps) {
  const input = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [failure, setFailure] = useState<{ url: string; message: string } | null>(null);
  const messageId = useId();

  useEffect(() => {
    if (!file || !confirmed) {
      setPreviewUrl('');
      return;
    }

    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file, confirmed]);

  function selectFiles(files: FileList | null) {
    if (disabled || !files?.length) return;

    const candidate = files[0];
    if (files.length > 1 || !/\.mp4$/i.test(candidate.name)) {
      // 換檔失敗時取消待上傳的舊檔，已確認的預覽則保留。
      if (!confirmed) onSelect(null);
      setError(files.length > 1 ? '一次只能選擇一支 MP4 影片' : '請選擇 MP4 影片');
      return;
    }

    setError('');
    setFailure(null);
    onSelect(candidate);
  }

  const selectionInfo = (
    <div id={messageId} className="selection-info" aria-live="polite" aria-atomic="true">
      {file ? (
        <>
          <p className="drop-label filename">{file.name}</p>
          <p className="file-status">{confirmed ? '影片已上傳' : '待上傳'}</p>
        </>
      ) : <p className="drop-label">拖放一支 MP4 影片到這裡</p>}
      {error && <p className="error">{error}</p>}
    </div>
  );

  const chooseButton = (
    <button type="button" disabled={disabled} className={`button ${confirmed ? 'button-outline' : 'button-primary'}`} aria-describedby={messageId} onClick={() => input.current?.click()}>
      {file ? '更換影片' : '選擇影片'}
    </button>
  );

  return (
    <div className="file-picker">
      <input
        ref={input}
        type="file"
        accept=".mp4,video/mp4"
        aria-label="選擇原始影片"
        hidden
        onChange={(event) => {
          selectFiles(event.currentTarget.files);
          event.currentTarget.value = '';
        }}
      />
      {confirmed && <div className="video-toolbar">{selectionInfo}{chooseButton}</div>}
      <div
        className={`drop-zone${confirmed ? ' video-only' : ''}${dragging ? ' is-dragging' : ''}`}
        onDragEnter={(event) => {
          if (!event.dataTransfer.types.includes('Files')) return;
          event.preventDefault();
          dragDepth.current += 1;
          setDragging(true);
        }}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes('Files')) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
        }}
        onDragLeave={() => {
          dragDepth.current = Math.max(0, dragDepth.current - 1);
          if (dragDepth.current === 0) setDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          dragDepth.current = 0;
          setDragging(false);
          selectFiles(event.dataTransfer.files);
        }}
      >
        {!confirmed && (
          <>
            <span className="upload-symbol" aria-hidden="true">↑</span>
            {selectionInfo}
            {chooseButton}
          </>
        )}
        {confirmed && previewUrl && (failure?.url === previewUrl ? (
          <div className="preview-error" role="alert">
            <strong>無法預覽這支影片</strong>
            <p>{failure.message}</p>
            <p>請按「更換影片」重選原檔，或將影片重新匯出為 H.264 格式的 MP4。</p>
          </div>
        ) : (
          <video
            key={previewUrl}
            className="video-preview"
            aria-label="原始影片預覽"
            controls
            playsInline
            preload="metadata"
            src={previewUrl}
            onLoadedMetadata={({ currentTarget }) => {
              if (!currentTarget.videoWidth) {
                setFailure({ url: previewUrl, message: '瀏覽器沒有讀到可播放的影像。' });
              }
            }}
            onError={({ currentTarget }) => {
              const code = currentTarget.error?.code;
              setFailure({
                url: previewUrl,
                message: code === 1 || code === 2
                  ? '讀取中斷，請確認原檔仍可開啟。'
                  : '瀏覽器可能不支援這支 MP4 的影片編碼，或檔案已損壞。',
              });
            }}
          />
        ))}
      </div>
    </div>
  );
}
