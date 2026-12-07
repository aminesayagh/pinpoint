import '@/lib/scan'; // before React: see the file
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'motion/react';
import '@/assets/tailwind.css';
import { followOffset } from '@/features/feedback/CommentField';
import { CommentCard } from './CommentCard';

followOffset();
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* Less motion when the reviewer's system asks for it. */}
    <MotionConfig reducedMotion="user">
      <CommentCard id={new URLSearchParams(location.search).get('id') ?? ''} />
    </MotionConfig>
  </StrictMode>,
);
