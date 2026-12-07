import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/assets/tailwind.css';
import { Composer } from './Composer';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Composer />
  </StrictMode>,
);
