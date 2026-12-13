// <dialog> 關閉後會立刻消失，各瀏覽器對 display 過渡的支援也不一致。
// 做法：關閉時放一個不可互動的複本播放淡出，再移除。
document.addEventListener('close', event => {
  const dialog = event.target;
  if (!(dialog instanceof HTMLDialogElement) || dialog.open) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const layer = document.createElement('div');
  layer.className = 'dialog-ghost';
  layer.inert = true;
  const copy = dialog.cloneNode(true) as HTMLDialogElement;
  // id 和 radio 的 name 若重複，會影響原本的彈窗。
  for (const node of [copy, ...copy.querySelectorAll('[id], [name]')]) {
    node.removeAttribute('id');
    node.removeAttribute('name');
  }
  copy.setAttribute('open', '');
  layer.append(copy);
  dialog.after(layer);
  window.setTimeout(() => layer.remove(), 200);
}, true);
