import '@/lib/theme'; // light or dark, as the browser is set
import '@/lib/scan'; // before React: see the file
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'motion/react';
import '@/assets/tailwind.css';
import { followOffset } from '@/features/feedback/CommentField';
import { Composer } from './Composer';
import { useOpened } from '@/lib/framePort';

followOffset();

/** MAS-223: one frame for every box, kept loaded: it shows a new box each time the page opens one. */
function Box() {
  const open = useOpened<{ recorded: boolean }>();
  return open ? <Composer key={open.gen} recorded={open.data.recorded} /> : null;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* Less motion when the reviewer's system asks for it. */}
    <MotionConfig reducedMotion="user">
      <Box />
    </MotionConfig>
  </StrictMode>,
);
