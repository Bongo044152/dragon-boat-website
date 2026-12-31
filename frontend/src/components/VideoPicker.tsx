import { useId, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';

type VideoPickerProps = {
  file: File | null;
  uploadedName?: string;
  confirmed: boolean;
  disabled?: boolean;
  processingLabel?: string;
  children?: ReactNode;
  extraAction?: ReactNode;
  input: RefObject<HTMLInputElement | null>;
  hideChooseButton?: boolean;
  onRequestPick?: (pick: () => void) => void;
  onSelect: (file: File | null) => void;
};

export function VideoPicker({ file, uploadedName, confirmed, disabled, processingLabel, children, extraAction, input, hideChooseButton, onRequestPick, onSelect }: VideoPickerProps) {
  const dragDepth = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState('');
  const messageId = useId();

  function selectFiles(files: FileList | null) {
    if (disabled || !files?.length) return;

    const candidate = files[0];
    if (files.length > 1 || !/\.(mp4|mov)$/i.test(candidate.name)) {
      // 換檔失敗時取消待上傳的舊檔，已上傳的任務則保留。
      if (!confirmed) onSelect(null);
      setError(files.length > 1 ? '一次只能選擇一支影片' : '請選擇 MP4 或 MOV 影片');
      return;
    }

    setError('');
    onSelect(candidate);
  }

  const filename = file?.name ?? uploadedName;
  const selectionInfo = (
    <div id={messageId} className="selection-info" aria-live="polite" aria-atomic="true">
      {filename ? (
        <>
          <p className="drop-label filename" title={filename}>{filename}</p>
          <p className={confirmed || processingLabel ? 'file-status' : 'file-status is-pending'}>{confirmed ? '影片已上傳' : processingLabel ?? '尚未上傳'}</p>
        </>
      ) : <p className="drop-label">將影片拖放到這裡</p>}
      {error && <p className="error">{error}</p>}
    </div>
  );

  const chooseButton = !hideChooseButton && (
    <button type="button" disabled={disabled} className={`button ${filename || confirmed ? 'button-outline' : 'button-primary'}`} aria-describedby={messageId}
      onClick={() => {
        const pick = () => input.current?.click();
        if (onRequestPick) onRequestPick(pick);
        else pick();
      }}>
      {confirmed && !file ? '上傳其他影片' : file ? '更換影片' : '選擇影片'}
    </button>
  );

  const actions = extraAction ? <div className="picker-actions">{chooseButton}{extraAction}</div> : chooseButton;

  return (
    <div className="file-picker">
      <input
        ref={input}
        type="file"
        accept=".mp4,.mov,video/mp4,video/quicktime"
        aria-label="選擇原始影片"
        hidden
        onChange={(event) => {
          selectFiles(event.currentTarget.files);
          event.currentTarget.value = '';
        }}
      />
      {confirmed ? (
        <>
          <div className="video-toolbar">{selectionInfo}{actions}</div>
          <div className="video-stage">{children}</div>
        </>
      ) : (
        <div
          className={`drop-zone${dragging ? ' is-dragging' : ''}`}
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
          <span className="upload-symbol" aria-hidden="true">↑</span>
          {selectionInfo}
          {actions}
        </div>
      )}
    </div>
  );
}
