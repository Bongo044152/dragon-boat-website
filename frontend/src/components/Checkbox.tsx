import type { InputHTMLAttributes } from 'react';

// 樣式改自 Uiverse.io kyle1dev 的 ios-checkbox（MIT），顏色換成網站主題色。
export function Checkbox(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  return (
    <span className="ios-checkbox">
      <input type="checkbox" {...props} />
      <span className="ios-checkbox-box" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none">
          <path d="M4 12L10 18L20 6" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    </span>
  );
}
