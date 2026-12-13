import type { PointerEvent } from 'react';

// 點彈窗外的空白處等於「取消」。按下的位置也要在彈窗外，避免在裡面拖曳選字時誤關。
export function onBackdrop(cancel: (dialog: HTMLDialogElement) => void) {
  return {
    onPointerDown(event: PointerEvent<HTMLDialogElement>) {
      const dialog = event.currentTarget;
      const { left, right, top, bottom } = dialog.getBoundingClientRect();
      const outside = event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom;
      if (event.button !== 0 || event.target !== dialog || !outside) return;
      dialog.addEventListener('click', click => { if (click.target === dialog) cancel(dialog); }, { once: true });
    },
  };
}
