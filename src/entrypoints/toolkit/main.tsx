import '@/lib/scan'; // before React: see the file
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/assets/tailwind.css';
import { Toolkit } from './Toolkit';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Toolkit />
  </StrictMode>,
);
