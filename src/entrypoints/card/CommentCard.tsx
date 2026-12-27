import { i18n } from '#i18n';
// The comment card, opened from a pin on the reviewed page (MAS-202: UC-75 open, UC-81 time,
// UC-32 edit, UC-33 delete; MAS-203: UC-15 answer, UC-76 make an answer its own issue), drawn as
// comment-card on the board (MAS-222): a header, then each comment and answer with the person's
// picture, name and time, then the reply row. An extension frame: it reads and writes the comment
// itself, and the side panel follows through the database's change notification. It tells the page
// script (pins.ts) its height and when to close.
import { toPage } from '@/lib/framePort';
import { IconButton } from '@/components/IconButton';
import { X } from 'lucide-react';
import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { frameHeight, viewerFrame, watchFloating } from '@/features/feedback/CommentField';
import { Keep, Resize } from '@/components/Show';
import { tv } from '@/components/ui';
import { CommentItem, type AiReply, type Origin } from '@/features/feedback/CommentItem';
import { getComment } from '@/lib/db';
import { useLive } from '@/lib/useLive';
import { useResizeObserver } from '@react-aria/utils';

const cardClass = tv({
  base: 'flex flex-col gap-medium rounded-card bg-surface p-small text-sm text-foreground shadow-page',
  // Its page isn't dimmed: a white card on a white page needs an edge.
  variants: { gone: { true: 'border border-border' } },
});
const BODY = { current: document.body };
const PAD = 28; // the body's bottom padding, kept under a menu that floats past the card
const onViewer = viewerFrame;
// `card`: its own height, without a menu hanging out of it: the page places it by that.
const report = () => {
  // The card itself plus the body's padding (12 above, 28 below), without the room its menu takes.
  const dialog = document.querySelector('[role="dialog"]');
  const card = dialog ? Math.ceil(dialog.getBoundingClientRect().height) + 12 + 28 : undefined;
  toPage({ size: frameHeight(PAD), card });
};

/** The page focuses the frame: hand it on to the first field or button, unless one has it. */
function focusFirst() {
  if (document.activeElement === document.body)
    // The reply box first: on the "⋯" button, the focus ring showed as a big blue circle.
    (document.querySelector<HTMLElement>('textarea') ?? document.querySelector('button'))?.focus();
}

/**
 * `edit`: opened by the side panel's Edit, the comment is being edited from the start. A
 * click elsewhere or Esc closes it (pins.ts), so the card has no ×; `gone`: what she selected left the page, there is no
 * pin, and the card says so with its own ×. `gone`, `ai` and `origin` wait for the page script and the
 * backend: only the stories give them.
 */
export function CommentCard({
  id,
  edit = false,
  gone = false,
  ai,
  origin,
}: {
  id: string;
  edit?: boolean;
  gone?: boolean;
  ai?: AiReply;
  origin?: Origin;
}) {
  const comment = useLive(() => getComment(id), id);
  // The comment or the answer being edited.
  const [editing, setEditing] = useState<string | undefined>(edit ? id : undefined);
  // Room under the card while a menu is open, so it opens below without being squeezed.
  const [menuOpen, setMenuOpen] = useState(false);

  useLayoutEffect(report);
  // Each change of the body's size (React Aria's observer).
  useResizeObserver({ ref: BODY, onResize: report });
  useEffect(() => {
    // The menu is drawn outside the card (a portal), so its arrival doesn't resize the body.
    // Floating parts (menus, the emoji picker) don't resize the body: measure when they come, and
    // again once their opening animation has ended.
    const stopFloating = watchFloating(report);
    window.addEventListener('focus', focusFirst);
    return () => {
      stopFloating();
      window.removeEventListener('focus', focusFirst);
    };
  }, []);
  // Esc leaves editing, then closes the card.
  const viewing = !editing;
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (viewing) toPage('close');
      else setEditing(undefined);
    };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [viewing]);
  // The frame may get focus before the comment is read: hand it on once the card is drawn.
  const loaded = !comment.loading;
  useEffect(() => {
    if (loaded && document.hasFocus()) focusFirst();
  }, [loaded]);

  const c = comment.value;
  const card = (children: ReactNode) => (
    // Its size follows what it shows (editing, a new answer): Resize draws the change, and
    // everything inside is a Keep, never stretched.
    <Resize
      role="dialog"
      aria-label={i18n.t('card.comment')}
      className={cardClass({ gone })}
      style={{ marginBottom: menuOpen ? 96 : 0 }}
    >
      {gone && (
        <Keep className="flex items-center justify-between gap-small text-xs text-muted">
          {i18n.t('card.gone')}
          <IconButton label={i18n.t('card.close')} onPress={() => toPage('close')}>
            <X size={16} />
          </IconButton>
        </Keep>
      )}
      <Keep className="flex flex-col">{children}</Keep>
    </Resize>
  );

  if (!loaded) return null;
  if (comment.error)
    return card(
      <p className="text-xs text-danger">{i18n.t('card.readFailed', [comment.error.message])}</p>,
    );
  if (!c) return card(<p className="text-xs text-muted">{i18n.t('errors.commentGone')}</p>);
  return card(
    <CommentItem
      comment={c}
      open
      scrolls
      ai={ai}
      origin={origin}
      editing={editing}
      onEdit={setEditing}
      onViewer={onViewer}
      onMenuOpen={setMenuOpen}
      onEscape={() => toPage('close')}
      onDeleted={() => toPage('close')}
    />,
  );
}
