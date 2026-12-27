// The plan of a story (design: Story card, R01 to R20): what a client does on the site, step by
// step, and under each step the comments on what got in their way. One card per story, which shows
// its last run. At rest it shows no action: the check of a comment, the arrow of a step and the
// plan's ⋯ come with the mouse or the keyboard.
import { i18n } from '#i18n';
import { Check, ChevronDown, ChevronRight, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Hint, IconButton } from '@/components/IconButton';
import { Separator, tv } from '@/components/ui';
import { onCard } from '@/features/feedback/CommentItem';
import { PastedImages } from '@/features/feedback/PastedImages';
import { TextLink } from './Message';
import { StoryMenu, type StoryActions } from './ObjectMenu';

export type PlanComment = {
  id: string;
  text: string;
  images?: Blob[];
  /** In the reviewer's comments. */
  validated?: boolean;
  /** Found by an earlier run, not by the last one. */
  gone?: boolean;
};
export type Step = {
  id: string;
  name: string;
  state: 'todo' | 'doing' | 'done' | 'failed';
  /** One gray line under the step in progress: "Looking for size 42…", "Paused". */
  note?: string;
  comments?: PlanComment[];
};

export function StoryCard({
  steps,
  open,
  onOpen,
  onValidate,
  onSee,
  actions,
}: {
  steps: Step[];
  /** The open comment: also the one attached to the message field. */
  open?: string;
  onOpen: (id?: string) => void;
  onValidate: (id: string) => void;
  /** Opens a validated comment in the Comments tab. */
  onSee: (id: string) => void;
  /** Its ⋯, once the story ended. */
  actions?: StoryActions;
}) {
  // Folded or opened by hand, by step: it wins over the step folding by itself.
  const [byHand, setByHand] = useState<Record<string, boolean>>({});
  // After a run again, what is left is shown even when it was validated before: a step folds only
  // once something in it is validated now.
  const again = steps.some((s) => s.comments?.some((c) => c.gone));
  const [validatedNow, setValidatedNow] = useState<string[]>([]);
  // A run starts, with nothing found yet: what was folded in the last one is forgotten.
  if (!steps.some((s) => s.comments?.length)) {
    if (validatedNow.length) setValidatedNow([]);
    if (Object.keys(byHand).length) setByHand({});
  }
  // An article, not a section: a chat holds one plan per story, too many for landmarks.
  return (
    <article
      aria-label={i18n.t('story.plan')}
      className="group/plan rounded-card bg-surface text-sm shadow-surface"
    >
      <div className="flex h-10 items-center justify-between pr-tiny pl-medium">
        <h3 className="font-medium">{i18n.t('story.plan')}</h3>
        {actions && (
          <span className="opacity-0 group-hover/plan:opacity-100 has-focus-visible:opacity-100 has-aria-expanded:opacity-100">
            <StoryMenu {...actions} />
          </span>
        )}
      </div>
      <Separator />
      <ol className="flex flex-col gap-tiny px-medium pt-medium pb-small">
        {steps.map((s, i) => {
          const comments = s.comments ?? [];
          const allValidated =
            comments.length > 0 &&
            comments.every((c) => c.validated || c.gone) &&
            (!again || validatedNow.includes(s.id));
          // Not under the reviewer's eyes: a comment they have open stays there.
          const folded = byHand[s.id] ?? (allValidated && !comments.some((c) => c.id === open));
          return (
            <StepRow
              key={s.id}
              step={s}
              last={i === steps.length - 1}
              folded={folded}
              onFold={() => {
                setByHand({ ...byHand, [s.id]: !folded });
                if (comments.some((c) => c.id === open)) onOpen(undefined);
              }}
            >
              {comments.map((c) => (
                <PlanCommentBox
                  key={c.id}
                  comment={c}
                  open={c.id === open}
                  onToggle={() => onOpen(c.id === open ? undefined : c.id)}
                  onValidate={() => {
                    setValidatedNow([...validatedNow, s.id]);
                    onValidate(c.id);
                  }}
                  onSee={() => onSee(c.id)}
                />
              ))}
            </StepRow>
          );
        })}
      </ol>
    </article>
  );
}

const markClass = tv({
  base: 'grid size-5 flex-none place-items-center rounded-full',
  variants: {
    state: {
      todo: 'border border-muted',
      doing: 'border-2 border-foreground',
      done: 'bg-foreground text-surface',
      failed: 'border border-foreground',
    },
  },
});
export const Mark = ({ state }: { state: Step['state'] }) => (
  <span role="img" aria-label={i18n.t(`story.${state}`)} className={markClass({ state })}>
    {state === 'doing' && <span className="size-2 rounded-full bg-foreground" />}
    {state === 'done' && <Check size={12} />}
    {state === 'failed' && <X size={12} />}
  </span>
);

const stepClass = tv({
  base: 'flex min-w-0 flex-1 flex-col',
  variants: { last: { true: 'pb-tiny', false: 'pb-medium' } },
});
const nameClass = tv({ base: 'break-words', variants: { todo: { true: 'text-muted' } } });

function StepRow({
  step,
  last,
  folded,
  onFold,
  children,
}: {
  step: Step;
  last: boolean;
  folded: boolean;
  onFold: () => void;
  children: ReactNode[];
}) {
  const name = <span className={nameClass({ todo: step.state === 'todo' })}>{step.name}</span>;
  const Arrow = folded ? ChevronRight : ChevronDown;
  return (
    <li className="flex gap-small">
      <span className="flex flex-none flex-col items-center gap-tiny">
        <Mark state={step.state} />
        {!last && <span aria-hidden className="w-px flex-1 bg-border" />}
      </span>
      <div className={stepClass({ last })}>
        {children.length ? (
          <button
            type="button"
            aria-expanded={!folded}
            onClick={onFold}
            className="group/step flex w-full cursor-pointer items-baseline gap-small rounded-(--pp-radius-mark) text-left outline-none focus-visible:ring-2 focus-visible:ring-focus"
          >
            {name}
            {folded && <span className="text-xs text-muted">{children.length}</span>}
            <Arrow
              size={16}
              className="ml-auto flex-none self-center text-muted opacity-0 group-hover/step:opacity-100 group-focus-visible/step:opacity-100"
            />
          </button>
        ) : (
          name
        )}
        {step.note && <span className="text-xs text-muted">{step.note}</span>}
        {children.length > 0 && !folded && (
          <div className="flex flex-col gap-small pt-small">{children}</div>
        )}
      </div>
    </li>
  );
}

const boxClass = tv({
  base: 'group/comment relative flex cursor-pointer items-start gap-tiny rounded-card border border-border py-tiny pl-medium has-[>button:focus-visible]:ring-2 has-[>button:focus-visible]:ring-focus',
  variants: {
    gone: { true: 'bg-background text-muted', false: 'bg-surface shadow-surface' },
    // Where the check is, or comes with the mouse. A closed draft keeps its whole width until
    // then; an open one keeps the check's place, so its lines don't move.
    check: {
      none: 'pr-medium',
      shown: 'pr-tiny',
      comes: 'pr-medium hover:pr-tiny has-focus-visible:pr-tiny',
    },
  },
});
const checkClass = tv({
  base: 'opacity-0 group-hover/comment:opacity-100 group-has-focus-visible/comment:opacity-100',
  variants: {
    open: {
      true: '',
      false:
        'absolute right-tiny group-hover/comment:static group-has-focus-visible/comment:static',
    },
  },
});
const wordsClass = tv({
  base: 'block w-full cursor-pointer py-1.5 text-left outline-none',
  variants: { open: { true: 'break-words whitespace-pre-wrap', false: 'truncate' } },
});

/** A comment under its step: one line; open, its whole text and its picture. */
function PlanCommentBox({
  comment: c,
  open,
  onToggle,
  onValidate,
  onSee,
}: {
  comment: PlanComment;
  open: boolean;
  onToggle: () => void;
  onValidate: () => void;
  onSee: () => void;
}) {
  const words = (
    <button type="button" aria-expanded={open} onClick={onToggle} className={wordsClass({ open })}>
      {c.text}
    </button>
  );
  return (
    <div
      className={boxClass({
        gone: !!c.gone,
        check: c.gone ? 'none' : c.validated || open ? 'shown' : 'comes',
      })}
      onClick={(e) => onCard(e) && onToggle()}
    >
      <div className="min-w-0 flex-1">
        {c.gone ? (
          <Hint plain label={i18n.t('story.gone')} placement="top">
            {words}
          </Hint>
        ) : (
          words
        )}
        {open && (!!c.images?.length || c.validated) && (
          <div className="flex items-center gap-medium pt-0.5 pb-2.5">
            {!!c.images?.length && <PastedImages images={c.images} />}
            {c.validated && !c.gone && (
              <span className="opacity-0 group-hover/comment:opacity-100 group-has-focus-visible/comment:opacity-100">
                <TextLink onPress={onSee}>{i18n.t('chat.seeIt')}</TextLink>
              </span>
            )}
          </div>
        )}
      </div>
      {c.gone ? null : c.validated ? (
        <span
          role="img"
          aria-label={i18n.t('story.validated')}
          className="grid size-(--pp-size-button) flex-none place-items-center text-muted"
        >
          <Check size={16} />
        </span>
      ) : (
        <span className={checkClass({ open })}>
          <IconButton label={i18n.t('list.validateIt', [c.text])} onPress={onValidate}>
            <Check size={16} />
          </IconButton>
        </span>
      )}
    </div>
  );
}
