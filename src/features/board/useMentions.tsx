import { i18n } from '#i18n';
import { Avatar } from '@/components/Avatar';
import { tv } from '@/components/ui';
import { useEffect, useId, useState, type KeyboardEvent, type RefObject } from 'react';
import { listSessions, SESSION_STATUS } from '@/lib/db';
import { useBoard, useConfiguration } from '@/features/board/useConfiguration';
import { useLive } from '@/lib/useLive';
import { keptMembers } from './linear/linearCache';
import { Sparkles } from 'lucide-react';
import { AI, insertMention, matching, mentionAt, type Member } from './mentions';

const listClass = tv({
  base: 'flex flex-col rounded-field bg-surface shadow-page',
  variants: { none: { true: 'p-medium text-xs text-muted', false: 'p-tiny text-sm' } },
});
/** A member in the mention list: shaded when chosen by the arrows or the pointer. */
const optionClass = tv({
  base: 'flex cursor-pointer items-center gap-small rounded-lg px-small py-tiny',
  variants: { active: { true: 'bg-default', false: '' } },
});

/**
 * The text with each "@username" of a team member in blue (the others stay plain): what the
 * reviewer sees will be a mention in Linear.
 */
export function highlightMentions(text: string, members: Member[]) {
  const names = new Set(members.map((m) => m.displayName.toLowerCase()));
  // A trailing line break needs one more line to keep the same height as the text box.
  const parts = (text + (text.endsWith('\n') ? ' ' : '')).split(/(@[\p{L}\p{N}._-]+)/u);
  return parts.map((p, i) => {
    const name = p.startsWith('@')
      ? p
          .slice(1)
          .replace(/[._-]+$/, '')
          .toLowerCase()
      : '';
    return names.has(name) ? (
      <span key={i} className="rounded bg-accent/10 text-accent-soft-foreground">
        {p}
      </span>
    ) : (
      p
    );
  });
}

/**
 * The members of the team that a session sends to (UC-80): `sessionId`'s, or the session in
 * progress (a comment being written). Empty until known.
 */
export function useTeamMembers(sessionId?: string) {
  const connected = !!useBoard()?.connected;
  const session = useLive(listSessions).value?.find((s) =>
    sessionId ? s.id === sessionId : s.status === SESSION_STATUS.in_progress,
  );
  const teamId = useConfiguration(session?.configuration_id)?.teamId;
  const [loaded, setLoaded] = useState<{ teamId: string; members: Member[] }>();
  useEffect(() => {
    if (!connected || !teamId) return;
    let live = true;
    const show = (members: Member[]) => {
      if (live) setLoaded({ teamId, members });
    };
    // Kept, or asked once ("@username" typed by hand still works meanwhile).
    keptMembers(teamId).then(show, () => {});
    return () => void (live = false);
  }, [connected, teamId]);
  // Another team's list, or one kept after a disconnect, is no list.
  return connected && loaded && loaded.teamId === teamId ? loaded.members : [];
}

/**
 * "@" in a text box opens a list; ↑ ↓ choose, Enter or Tab picks, Esc closes it. Spread `textarea`
 * on the text box and draw `found` as options (`${id}-${i}`) in a listbox `id`. `onKeyDown` returns
 * true when the list used the key, so the box's own keys (Enter sends, Esc cancels) wait.
 */
export function useAtList<T>(
  text: string,
  ref: RefObject<HTMLTextAreaElement | null>,
  /** What the letters after "@" find; nothing found, no list. */
  find: (query: string) => T[],
  /** Puts the choice in the text; returns where the caret goes. */
  onPick: (item: T, at: { start: number }, caret: number) => number,
) {
  const id = useId();
  const [caret, setCaret] = useState(0);
  const [index, setIndex] = useState(0);
  const [closedAt, setClosedAt] = useState<number>(); // Esc: closed for this "@"
  const at = mentionAt(text, caret);
  const found = at && at.start !== closedAt ? find(at.query) : [];
  const open = found.length > 0;
  /** Letters after "@" that find nobody. */
  const none = !!at?.query && at.start !== closedAt && !open;
  const active = Math.min(index, found.length - 1);

  const track = () => {
    const t = ref.current;
    if (!t) return;
    setCaret(t.selectionStart);
    // Esc closed the list for one "@": once it is gone, the next one opens it again.
    if (!mentionAt(t.value, t.selectionStart)) setClosedAt(undefined);
  };
  function pick(item: T) {
    if (!at) return;
    const next = onPick(item, at, caret);
    setCaret(next);
    setIndex(0);
    requestAnimationFrame(() => ref.current?.setSelectionRange(next, next));
  }

  function onKeyDown(e: KeyboardEvent) {
    if (!open || e.nativeEvent.isComposing) return false;
    const move = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (move) setIndex((active + move + found.length) % found.length);
    else if (e.key === 'Enter' || e.key === 'Tab') pick(found[active]!);
    else if (e.key === 'Escape') setClosedAt(at!.start);
    else return false;
    e.preventDefault();
    e.stopPropagation();
    return true;
  }

  return {
    id,
    found,
    open,
    none,
    close: () => setClosedAt(at?.start),
    active,
    /** The letters after "@", while the list is open. */
    query: open ? at!.query : undefined,
    setIndex,
    pick,
    onKeyDown,
    /** After text was put in by code (the @ button): looks at the caret again. */
    track,
    textarea: {
      ref,
      onSelect: track,
      onInput: track, // the caret moves with each letter, before any key is released
      onKeyUp: track,
      onClick: track,
      // Its own role stays (a text on several lines can't be a combobox): the names are told by the
      // three below.
      'aria-autocomplete': 'list' as const,
      'aria-controls': open ? id : undefined,
      'aria-activedescendant': open ? `${id}-${active}` : undefined,
    },
  };
}

/** "@" lists the matching members (useAtList): show `list` under the text box. */
export function useMentions(
  members: Member[],
  text: string,
  setText: (t: string) => void,
  ref: RefObject<HTMLTextAreaElement | null>,
) {
  const { id, found, open, none, close, active, setIndex, pick, onKeyDown, track, textarea } =
    useAtList(
      text,
      ref,
      (query) => matching(members, query),
      (m, at, caret) => {
        const next = insertMention(text, at, caret, m);
        setText(next.text);
        return next.caret;
      },
    );
  return {
    /** Esc closes "No one has this name." too, before the box's own Esc. */
    onKeyDown: (e: KeyboardEvent) => {
      if (!none || !members.length || e.key !== 'Escape') return onKeyDown(e);
      close();
      e.preventDefault();
      e.stopPropagation();
      return true;
    },
    track,
    textarea,
    // No team known yet: nothing to say about a name.
    list:
      none && members.length > 0 ? (
        <p role="status" className={listClass({ none: true })}>
          {i18n.t('field.noMember')}
        </p>
      ) : (
        open && (
          <ul
            id={id}
            role="listbox"
            aria-label={i18n.t('field.members')}
            className={listClass({ none: false })}
          >
            {found.map((m, i) => (
              <li
                key={m.id}
                id={`${id}-${i}`}
                role="option"
                aria-selected={i === active}
                className={optionClass({ active: i === active })}
                // Keep the focus in the text box.
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setIndex(i)}
                onClick={() => pick(m)}
              >
                {m === AI ? (
                  <span className="grid size-(--pp-size-picture) flex-none place-items-center rounded-full bg-foreground text-surface">
                    <Sparkles size={16} />
                  </span>
                ) : (
                  <Avatar name={m.name} url={m.avatarUrl} />
                )}
                <span className="truncate text-foreground">{m.name}</span>
              </li>
            ))}
          </ul>
        )
      ),
  };
}
