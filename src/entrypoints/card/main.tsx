import '@/lib/theme'; // light or dark, as the browser is set
import '@/lib/scan'; // before React: see the file
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'motion/react';
import '@/assets/tailwind.css';
import { followOffset } from '@/features/feedback/CommentField';
import { CommentCard } from './CommentCard';
import { useOpened } from '@/lib/framePort';

followOffset();

/** MAS-223: one frame for every card, kept loaded: it shows the comment the page opens. */
function Card() {
  const open = useOpened<{ id: string; edit: boolean }>();
  return open ? <CommentCard key={open.gen} id={open.data.id} edit={open.data.edit} /> : null;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* Less motion when the reviewer's system asks for it. */}
    <MotionConfig reducedMotion="user">
      <Card />
    </MotionConfig>
  </StrictMode>,
);
