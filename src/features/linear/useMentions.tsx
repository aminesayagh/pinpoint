import { i18n } from '#i18n';
import { Avatar } from '@/components/Avatar';
import { tv } from '@heroui/react';
import { useEffect, useId, useState, type KeyboardEvent, type RefObject } from 'react';
import { listSessions, SESSION_STATUS } from '@/lib/db';
import { useBoard, useConfiguration } from '@/features/linear/useConfiguration';
import { useLive } from '@/lib/useLive';
import { teamMembers } from '@/lib/store';
import { getMembers } from './api';
import { validToken } from './oauth';
import { insertMention, matching, mentionAt, type Member } from './mentions';

/** A member in the mention list: shaded when chosen by the arrows or the pointer. */
const optionClass = tv({
  base: 'flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5',
  variants: { active: { true: 'bg-default/60', false: '' } },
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
      <span key={i} className="rounded bg-[#2563eb]/10 text-[#2563eb]">
        {p}
      </span>
    ) : (
      p
    );
  });
}

/** After this, the kept members are shown, then asked again from Linear. */
const MEMBERS_FRESH = 10 * 60_000;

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
    void (async () => {
      const kept = (await teamMembers.getValue())[teamId];
      if (kept) show(kept.members);
      if (kept && Date.now() - kept.at < MEMBERS_FRESH) return;
      // Never a refresh from here: the comment box can close before it is saved. The side panel
      // refreshes; until then, no new list ("@username" typed by hand still works).
      const token = await validToken();
      const members = token ? await getMembers(token, teamId) : undefined;
      if (!members) return;
      show(members);
      const all = await teamMembers.getValue();
      await teamMembers.setValue({ ...all, [teamId]: { at: Date.now(), members } });
    })().catch(() => {});
    return () => void (live = false);
  }, [connected, teamId]);
  // Another team's list, or one kept after a disconnect, is no list.
  return connected && loaded && loaded.teamId === teamId ? loaded.members : [];
}

/**
 * "@" in a text box lists the matching members; ↑ ↓ choose, Enter or Tab picks, Esc closes the
 * list. Spread `textarea` on the text box and show `list` under it. `onKeyDown` returns true when
 * the list used the key, so the box's own keys (Enter sends, Esc cancels) wait.
 */
export function useMentions(
  members: Member[],
  text: string,
  setText: (t: string) => void,
  ref: RefObject<HTMLTextAreaElement | null>,
) {
  const id = useId();
  const [caret, setCaret] = useState(0);
  const [index, setIndex] = useState(0);
  const [closedAt, setClosedAt] = useState<number>(); // Esc: closed for this "@"
  const at = mentionAt(text, caret);
  const found = at && at.start !== closedAt ? matching(members, at.query) : [];
  const open = found.length > 0;
  const active = Math.min(index, found.length - 1);

  const track = () => {
    const t = ref.current;
    if (!t) return;
    setCaret(t.selectionStart);
    // Esc closed the list for one "@": once it is gone, the next one opens it again.
    if (!mentionAt(t.value, t.selectionStart)) setClosedAt(undefined);
  };
  function pick(m: Member) {
    if (!at) return;
    const next = insertMention(text, at, caret, m);
    setText(next.text);
    setCaret(next.caret);
    setIndex(0);
    requestAnimationFrame(() => ref.current?.setSelectionRange(next.caret, next.caret));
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
    onKeyDown,
    /** After text was put in by code (the @ button): looks at the caret again. */
    track,
    textarea: {
      ref,
      onSelect: track,
      onInput: track, // the caret moves with each letter, before any key is released
      onKeyUp: track,
      onClick: track,
      role: 'combobox',
      'aria-autocomplete': 'list' as const,
      'aria-expanded': open,
      'aria-controls': open ? id : undefined,
      'aria-activedescendant': open ? `${id}-${active}` : undefined,
    },
    list: open && (
      <ul
        id={id}
        role="listbox"
        aria-label={i18n.t('field.members')}
        className="flex flex-col gap-0.5 rounded-xl border border-default bg-surface p-1 text-sm shadow-lg"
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
            <Avatar name={m.name} url={m.avatarUrl} size={22} />
            <span className="truncate text-foreground">{m.name}</span>
            <span className="truncate text-xs text-muted">@{m.displayName}</span>
          </li>
        ))}
      </ul>
    ),
  };
}
