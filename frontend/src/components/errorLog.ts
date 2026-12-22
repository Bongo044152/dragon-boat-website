// 暫時的除錯面板，網址加 ?error=true 才載入。移除時刪掉本檔、main.tsx 的 import 與兩個 Worker 的 reason。
export {};

let list: HTMLElement | undefined;

function show(source: string, detail: unknown) {
  const text = detail instanceof Error ? detail.stack ?? String(detail) : typeof detail === 'string' ? detail : JSON.stringify(detail) ?? String(detail);
  if (!list) {
    const panel = document.createElement('div');
    panel.setAttribute('role', 'log');
    panel.setAttribute('aria-label', '錯誤訊息');
    panel.popover = 'manual';
    panel.style.cssText = 'position:fixed;inset:auto 12px 12px auto;margin:0;width:min(520px,calc(100vw - 24px));max-height:45vh;overflow:auto;padding:10px 12px;border:2px solid #e5484d;border-radius:8px;background:#1c1315;color:#ffd9da;font:13px/1.5 ui-monospace,monospace';
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = '清除';
    close.style.cssText = 'float:right;padding:4px 10px;border:1px solid #e5484d;border-radius:6px;background:none;color:inherit;cursor:pointer';
    list = document.createElement('div');
    const items = list;
    close.onclick = () => { items.replaceChildren(); panel.hidePopover(); };
    panel.append(close, list);
    document.body.append(panel);
  }
  const item = document.createElement('div');
  item.style.cssText = 'padding:6px 0;border-bottom:1px solid #5b2a2d;white-space:pre-wrap;overflow-wrap:anywhere';
  item.textContent = `${new Date().toLocaleTimeString('zh-TW', { hour12: false })}　${source}\n${text}`;
  list.prepend(item);
  const panel = list.parentElement!;
  // 重開一次讓面板疊在對話框上面
  if (panel.matches(':popover-open')) panel.hidePopover();
  panel.showPopover();
}

window.addEventListener('error', (event: Event) => {
  if (event instanceof ErrorEvent) show('程式錯誤', event.error ?? event.message);
  else if (event.target instanceof HTMLElement) show('資源載入失敗', event.target.outerHTML.slice(0, 300));
}, true);
window.addEventListener('unhandledrejection', event => show('未處理的 Promise', event.reason));

const consoleError = console.error;
console.error = (...values: unknown[]) => {
  consoleError(...values);
  show('console.error', values.map(value => value instanceof Error ? value.stack : String(value)).join(' '));
};

const nativeFetch = window.fetch;
window.fetch = async (input, init) => {
  const name = `${init?.method ?? 'GET'} ${input instanceof Request ? input.url : input}`;
  try {
    const response = await nativeFetch(input, init);
    if (!response.ok) show(`請求失敗 ${response.status}　${name}`, await response.clone().text());
    else if (response.headers.get('content-type')?.includes('json')) {
      const data = await response.clone().json().catch(() => null);
      if (data?.status === 'failed') show(`分析失敗　${name}`, '後端沒有回傳原因，詳細訊息在 docker logs');
    }
    return response;
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'AbortError')) show(`連線失敗　${name}`, error);
    throw error;
  }
};

const nativeSend = XMLHttpRequest.prototype.send;
XMLHttpRequest.prototype.send = function (body) {
  this.addEventListener('load', () => { if (this.status >= 400) show(`上傳失敗 ${this.status}`, this.response); });
  this.addEventListener('error', () => show('上傳連線失敗', '沒有收到伺服器回應'));
  nativeSend.call(this, body);
};

const NativeWorker = window.Worker;
window.Worker = class extends NativeWorker {
  constructor(url: string | URL, options?: WorkerOptions) {
    super(url, options);
    this.addEventListener('error', event => show('背景工作錯誤', event.message || '沒有訊息'));
    this.addEventListener('message', ({ data }) => { if (data?.reason) show('背景工作失敗', data.reason); });
  }
};
