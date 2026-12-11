import { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { DemoPage } from './pages/DemoPage';
import './styles/main.css';

const Colors = import.meta.env.DEV && new URLSearchParams(location.search).has('design')
  ? lazy(async () => ({ default: (await import('./design/ColorPreview')).ColorPreview }))
  : null;

createRoot(document.getElementById('root')!).render(
  <>
    {Colors && <Suspense fallback={null}><Colors /></Suspense>}
    <DemoPage />
  </>,
);
