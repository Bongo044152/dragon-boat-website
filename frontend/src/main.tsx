import '@fontsource-variable/noto-sans-tc';
import { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { DemoPage } from './pages/DemoPage';
import './styles/main.css';
import './styles/workbench.css';
import './components/dialogExit';

// 網址加 ?error 或 ?error=true 時，把所有錯誤列在畫面上
if (new URLSearchParams(location.search).has('error')) await import('./components/errorLog');

const Colors = import.meta.env.DEV && new URLSearchParams(location.search).has('design')
  ? lazy(async () => ({ default: (await import('./design/ColorPreview')).ColorPreview }))
  : null;

createRoot(document.getElementById('root')!).render(
  <>
    {Colors && <Suspense fallback={null}><Colors /></Suspense>}
    <DemoPage />
  </>,
);
