import '@/lib/theme'; // light or dark, as the browser is set
import '@/lib/scan'; // before React: see the file
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/assets/tailwind.css';
import App from './App';
import { PageViewerProvider } from '@/features/feedback/pageViewer';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* A media clicked here opens over the reviewed page. */}
    <PageViewerProvider>
      <App />
    </PageViewerProvider>
  </StrictMode>,
);
