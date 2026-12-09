import { useEffect, useId, useRef, useState } from 'react';

type VideoPickerProps = {
  file: File | null;
  confirmed: boolean;
  onSelect: (file: File) => void;
};

export function VideoPicker({ file, confirmed, onSelect }: VideoPickerProps) {
  const input = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [failedPreviewUrl, setFailedPreviewUrl] = useState('');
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
    if (!files?.length) return;

    const candidate = files[0];
    if (files.length > 1) {
      setError('一次只能選擇一支 MP4 影片');
      return;
    }
    if (!/\.mp4$/i.test(candidate.name)) {
      setError('請選擇 MP4 影片');
      return;
    }

    setError('');
    onSelect(candidate);
  }

  const selectionInfo = (
    <div id={messageId} className="selection-info" aria-live="polite" aria-atomic="true">
      {file ? (
        <>
          <p className="drop-label filename">{file.name}</p>
          <p className="file-status">{confirmed ? '影片已選定，尚未傳送到伺服器' : '待上傳'}</p>
        </>
      ) : <p className="drop-label">拖放 MP4 影片到這裡</p>}
      {error && <p className="error">{error}</p>}
    </div>
  );

  const chooseButton = (
    <button type="button" className={`button ${confirmed ? 'button-outline' : 'button-primary'}`} aria-describedby={messageId} onClick={() => input.current?.click()}>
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
        {confirmed && previewUrl && (
          <video
            key={previewUrl}
            className="video-preview"
            aria-label="原始影片預覽"
            controls
            playsInline
            preload="metadata"
            src={previewUrl}
            onError={() => setFailedPreviewUrl(previewUrl)}
          />
        )}
      </div>
      {confirmed && previewUrl && failedPreviewUrl === previewUrl && (
        <p className="error" role="alert">瀏覽器無法播放這支 MP4，請選擇另一支影片。</p>
      )}
    </div>
  );
}
