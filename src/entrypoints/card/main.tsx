import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/assets/tailwind.css';
import { CommentCard } from './CommentCard';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CommentCard id={new URLSearchParams(location.search).get('id') ?? ''} />
  </StrictMode>,
);
