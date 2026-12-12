// 團隊雲端模式：只有從 Dragon Cloud 帶憑證進來的分頁才啟用。
import type { PaddleResult } from './ResultPlayer';

// 寫死，不可從網址或訊息取得
export const CLOUD = 'https://dragon.bongo.men';
const KEY = 'dc-ticket';

// 憑證不解析、不驗證、不送往任何伺服器，讀到後立刻從網址列拿掉
function readTicket() {
  if (location.hash.startsWith('#dc=')) {
    sessionStorage.setItem(KEY, decodeURIComponent(location.hash.slice(4)));
    history.replaceState(history.state, '', location.pathname + location.search);
  }
  return sessionStorage.getItem(KEY);
}

export const ticket = readTicket();

export type CloudMessage = { type: string; v: 1; [key: string]: unknown };
export type CloudWindow = { send: (message: CloudMessage) => void; close: () => void };

let opened: Window | null = null;

// 要在 click 事件裡呼叫，否則會被瀏覽器擋下。回傳 null 代表彈出視窗被擋
export function openCloud(
  path: '/site/pick' | '/site/save', onMessage: (message: CloudMessage) => void, onClose: () => void,
): CloudWindow | null {
  // 同名視窗只改 # 不會重新載入，先關掉上一個
  opened?.close();
  const win = window.open(`${CLOUD}${path}#dc=${encodeURIComponent(ticket ?? '')}`, 'dc-cloud', 'width=640,height=720');
  opened = win;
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
  const rows = result.frames.map((row) => row.length === 5
    ? [row[0].toFixed(3), row[1], row[2], row[3], row[4]].join(',')
    : `${row[0].toFixed(3)},,,,`);
  return new Blob([['time_s,grip_x,grip_y,blade_x,blade_y', ...rows, ''].join('\n')], { type: 'text/csv;charset=utf-8' });
}
