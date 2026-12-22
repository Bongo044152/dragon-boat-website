// 團隊雲端模式：只有從 Dragon Cloud 帶憑證進來的分頁才啟用。
import { useSyncExternalStore } from 'react';
import type { PaddleResult } from './ResultPlayer';

// 寫死，不可從網址或訊息取得
export const CLOUD = 'https://dragon.bongo.men';
const KEY = 'dc-ticket';

// 憑證不解析、不驗證、不送往任何伺服器，讀到後立刻從網址列拿掉
function readTicket() {
  if (location.hash.startsWith('#dc=')) {
    const value = location.hash.slice(4);
    history.replaceState(history.state, '', location.pathname + location.search);
    try {
      sessionStorage.setItem(KEY, decodeURIComponent(value));
    } catch (error) {
      // 編碼壞掉的網址當作沒帶憑證，不能讓整頁掛掉
      if (!(error instanceof URIError)) throw error;
    }
  }
  return sessionStorage.getItem(KEY);
}

let ticket = readTicket();

// 已開著的分頁只換 # 不會重新載入
function watchTicket(changed: () => void) {
  const read = () => { ticket = readTicket(); changed(); };
  window.addEventListener('hashchange', read);
  return () => window.removeEventListener('hashchange', read);
}

export const useTicket = () => useSyncExternalStore(watchTicket, () => ticket);

export type CloudMessage = { type: string; v: 1; [key: string]: unknown };
export type CloudWindow = { send: (message: CloudMessage) => void; close: () => void };

const opened: Record<string, Window | null> = {};

// 要在 click 事件裡呼叫，否則會被瀏覽器擋下。回傳 null 代表彈出視窗被擋
export function openCloud(
  path: '/site/pick' | '/site/save', onMessage: (message: CloudMessage) => void, onClose: () => void,
): CloudWindow | null {
  // 同名視窗只改 # 不會重新載入，先關掉上一個。選片和存檔各用各的視窗，互不打斷
  opened[path]?.close();
  const win = window.open(`${CLOUD}${path}#dc=${encodeURIComponent(ticket ?? '')}`,
    `dc-cloud${path.replaceAll('/', '-')}`, 'width=640,height=720');
  opened[path] = win;
  if (!win) return null;
  const receive = (event: MessageEvent) => {
    if (event.origin !== CLOUD || event.source !== win || event.data?.v !== 1) return;
    onMessage(event.data as CloudMessage);
  };
  const stop = () => {
    window.removeEventListener('message', receive);
    window.clearInterval(timer);
  };
  const timer = window.setInterval(() => {
    if (!win.closed) return;
    stop();
    onClose();
  }, 500);
  window.addEventListener('message', receive);
  return {
    send: (message) => win.postMessage(message, CLOUD),
    close: () => { stop(); win.close(); },
  };
}

export function paddleCsv(result: PaddleResult) {
  const rows = result.frames.map((row, index) => row.length === 5
    ? [row[0].toFixed(3), row[1], row[2], row[3], row[4], result.filled?.has(index) ? 1 : 0].join(',')
    : `${row[0].toFixed(3)},,,,,`);
  return new Blob([['time_s,grip_x,grip_y,blade_x,blade_y,filled', ...rows, ''].join('\n')], { type: 'text/csv;charset=utf-8' });
}
