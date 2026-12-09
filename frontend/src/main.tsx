import { createRoot } from 'react-dom/client';
import { DemoPage } from './pages/DemoPage';
import './styles/main.css';

const root = createRoot(document.getElementById('root')!);
root.render(<DemoPage />);

if (import.meta.env.DEV && new URLSearchParams(location.search).has('design')) {
  void import('./design/ColorPreview').then(({ ColorPreview }) => {
    root.render(<><ColorPreview /><DemoPage /></>);
  });
}
