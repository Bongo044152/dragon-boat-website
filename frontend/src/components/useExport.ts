import { useEffect, useRef, useState } from 'react';
import { openCloud, type CloudWindow } from './cloud';
import type { ExportMessage, TimeRange } from './exportWorker';
import type { Scene } from './overlay';

export function saveLocal(blob: Blob, name: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

// 影片匯出與存到雲端的狀態
export function useExport(file: File, scene: Scene, onVideoSaved: () => void) {
  const exporter = useRef<Worker | null>(null);
  const cloud = useRef<CloudWindow | null>(null);
  const [percent, setPercent] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState('');
  const baseName = file.name.replace(/\.(mp4|mov)$/i, '');
  const videoName = `${baseName}_槳影.mp4`;

  useEffect(() => () => { exporter.current?.terminate(); cloud.current?.close(); }, []);

  function stop() {
    exporter.current?.terminate();
    exporter.current = null;
    setPercent(null);
  }

  function render(done: (video: Blob) => void, onFail?: () => void, trim?: TimeRange) {
    if (exporter.current) return;
    const worker = new Worker(new URL('./exportWorker.ts', import.meta.url), { type: 'module' });
    exporter.current = worker;
    setFailed(false);
    setPercent(0);
    const fail = () => {
      stop();
      setFailed(true);
      onFail?.();
    };
    worker.onerror = fail;
    worker.onmessage = ({ data }: MessageEvent<ExportMessage>) => {
      if ('percent' in data) {
        setPercent(data.percent);
      } else if ('video' in data) {
        stop();
        done(data.video);
      } else {
        fail();
      }
    };
    worker.postMessage({ file, scene, trim });
  }

  function endCloud(message = '') {
    cloud.current?.close();
    cloud.current = null;
    stop();
    setSaving(false);
    setNote(message);
  }

  // 小視窗要在 click 當下開；檔案備妥且收到 dc:ready 之後才送出
  function toCloud(name: string, prepare: (done: (blob: Blob) => void) => void) {
    let ready = false;
    let blob: Blob | null = null;
    const send = () => {
      if (ready && blob) cloud.current?.send({ type: 'dc:save', v: 1, files: [{ name, blob }] });
    };
    const win = openCloud('/site/save', (message) => {
      if (message.type === 'dc:ready') {
        ready = true;
        send();
      } else if (message.type === 'dc:saved') {
        if (name === videoName) onVideoSaved();
        endCloud(`已存到雲端：${String(message.folder)}`);
      }
    }, () => endCloud());
    if (!win) {
      setNote('瀏覽器擋下了雲端視窗，請允許本站的彈出視窗後再試一次。');
      return;
    }
    cloud.current = win;
    setSaving(true);
    setNote('');
    setFailed(false);
    prepare((done) => {
      blob = done;
      send();
    });
  }

  return {
    percent, failed, saving, note, baseName,
    busy: percent !== null || saving,
    download(trim?: TimeRange) {
      render(video => {
        saveLocal(video, videoName);
        onVideoSaved();
      }, undefined, trim);
    },
    videoToCloud(trim?: TimeRange) {
      toCloud(videoName, done => render(done, () => endCloud(), trim));
    },
    fileToCloud(name: string, blob: Blob) {
      toCloud(name, done => done(blob));
    },
    cancel() {
      if (saving) endCloud(); else stop();
    },
  };
}
