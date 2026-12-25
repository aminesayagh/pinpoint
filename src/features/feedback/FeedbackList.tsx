import { i18n } from '#i18n';
import { cssVar } from '@/lib/cssVar';
import { Check, ChevronDown, GripVertical, ListFilter } from 'lucide-react';
import { motion, Reorder, useDragControls } from 'motion/react';
import { IconButton } from '@/components/IconButton';
import { For, Keep, Resize, Show, Variant } from '@/components/Show';
import { Card, Checkbox, Dropdown, Header, Label, Separator, tv } from '@/components/ui';
import { useEffect, useRef, useState } from 'react';
import {
  getUser,
  isAiDraft,
  renumberComments,
  validateComment,
  type CommentView,
  type User,
} from '@/lib/db';
import { AuthorPicture, authorName } from '@/features/chat/agents';
import { toTab } from '@/lib/messages';
import { Sending } from './CommentParts';
import { usePins, type PageTab } from './usePins';
import { useLive } from '@/lib/useLive';
import { ago } from '@/lib/time';
import { groupComments, pageKey, pageOf, pageTitle, type GroupBy, type SortBy } from './organize';
import { SavedThumbnail } from './Thumbnail';
import { CommentItem, CommentMenu, Lead } from './CommentItem';
import { MSG } from '@/lib/messageNames';

/** The page in the active tab, to know which rows can be shown on it. */
function useActivePage() {
  const [tab, setTab] = useState<PageTab>();
  useEffect(() => {
    const read = () =>
      void browser.tabs.query({ active: true, currentWindow: true }).then(([t]) =>
        setTab((prev) => {
          const next = t?.id && t.url ? { id: t.id, page: pageKey(t.url) } : undefined;
          return prev?.id === next?.id && prev?.page === next?.page ? prev : next;
        }),
      );
    // Only the active tab's address or end of loading matters, not every tab's title or sound.
    const updated = (
      _id: number,
      info: { url?: string; status?: string },
      t: { active: boolean },
    ) => t.active && (info.url || info.status === 'complete') && read();
    read();
    browser.tabs.onActivated.addListener(read);
    browser.tabs.onUpdated.addListener(updated);
    return () => {
      browser.tabs.onActivated.removeListener(read);
      browser.tabs.onUpdated.removeListener(updated);
    };
  }, []);
  return tab;
}

/**
 * Show on the page, for comments listed anywhere in the panel: on the page shown, its pin scrolls
 * into view and opens; on another page, that page opens first. `pins`: as for FeedbackList; only
 * the list draws them (`draw`), others only show one.
 */
export function useShowOnPage(
  items: CommentView[],
  pins: 'toolkit' | 'draw' | 'none',
  draw = pins === 'draw',
) {
  const tab = useActivePage();
  const { gone, recheck } = usePins(items, tab, draw);
  const [pending, setPending] = useState<CommentView>();
  const reveal = (c: CommentView, tabId: number) =>
    void toTab(tabId, { type: MSG.reveal, id: c.id }).then((found) => found === true || recheck());

  /** Its pin can show: it has one, and its element isn't known gone from the page shown. */
  const canShow = (c: CommentView) =>
    pins !== 'none' &&
    !!c.element &&
    (tab && pageOf(c) === tab.page ? !gone.has(c.id) : !!c.page_url);

  /** Show on the page: on the page shown, its pin scrolls into view and opens; on another page, that page opens first. */
  function open(c: CommentView) {
    if (tab && pageOf(c) === tab.page) {
      if (c.element && !gone.has(c.id)) reveal(c, tab.id);
      return;
    }
    if (!c.page_url) return;
    setPending(c);
    void browser.tabs.update(tab?.id, { url: c.page_url }).catch(() => setPending(undefined));
  }

  useEffect(() => {
    if (!pending) return;
    // Gives up after a while: a page that redirected elsewhere never shows the pin.
    const giveUp = setTimeout(() => setPending(undefined), 15_000);
    if (!tab || pageOf(pending) !== tab.page || !pending.element) return () => clearTimeout(giveUp);
    // Tried until the page has loaded and drawn its pins: a slow page takes a few seconds.
    let tries = 0;
    const t = setInterval(() => {
      void toTab(tab.id, { type: MSG.reveal, id: pending.id })
        .then((answer) => answer === true)
        .then((found) => {
          if (found || ++tries >= 12) {
            clearInterval(t);
            setPending(undefined);
            if (!found) recheck();
          }
        });
    }, 800);
    return () => (clearTimeout(giveUp), clearInterval(t));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once the tab shows its page
  }, [pending, tab]);

  return { tab, canShow, open };
}

/**
 * The comments of a session (UC-26 to UC-30). A row opens its comment in place (MAS-255): its page
 * may be gone, the comment is read, edited and answered here.
 */
export function FeedbackList({
  items,
  drafts = [],
  onActions,
  select,
  pins,
}: {
  /**
   * Who draws the comments as pins on the active tab's page (usePins): the toolkit, for the session
   * in progress; this list, for a session shown while none is in progress; nobody, for one shown
   * while another is in progress (the page shows that one's): then no row offers its pin.
   */
  pins: 'toolkit' | 'draw' | 'none';
  items: CommentView[];
  /**
   * The AI drafts, at the bottom: a check validates one, which then goes with the others (board:
   * comment-list, comment-list.only-drafts). In the ended session, an unchecked checkbox.
   */
  drafts?: CommentView[];
  /** MAS-254, the ended session: each unsent comment has a checkbox in place of its number. */
  select?: { checked: Set<string>; onChange: (checked: Set<string>) => void };
  /** The place for the session's +, after the filter. */
  onActions?: (el: HTMLElement | null) => void;
}) {
  const [group, setGroup] = useState<GroupBy>('page');
  const [sort, setSort] = useState<SortBy>('position');
  const { canShow, open } = useShowOnPage(items, pins);
  // A comment of another page: that page opens in the tab, then its pin opens once drawn.
  // A group being reordered: its comments' ids in the order dragged so far.
  const [dragging, setDragging] = useState<{ key: string; ids: string[] }>();
  /** Dropped: the group's comments take their numbers in the new order, sent ones unchanged. */
  function dropped(list: CommentView[]) {
    const ids = dragging?.ids;
    if (!ids) return;
    // A comment deleted meanwhile is left out.
    const drafts = ids
      .map((id) => list.find((c) => c.id === id))
      .filter((c): c is CommentView => !!c && !c.issue_id);
    const numbers = drafts.map((c) => c.sequence_number).sort((a, b) => a - b);
    // The list now follows the numbers, or the row would jump back to its place by position.
    setSort('order');
    void renumberComments(drafts.map((c, i) => ({ id: c.id, n: numbers[i]! }))).finally(() =>
      setDragging(undefined),
    );
  }
  const user = useLive(getUser).value;
  const groups = groupComments(items, group, sort);
  // Shift-click checks every comment between the last one clicked and this one, as listed.
  const anchor = useRef<string>(undefined);
  function check(id: string, on: boolean, shift: boolean) {
    if (!select) return;
    const order = groups
      .flatMap((g) => g.items)
      .filter((c) => c.status === 'draft')
      .map((c) => c.id);
    const [a, b] = [order.indexOf(anchor.current ?? ''), order.indexOf(id)];
    const ids = shift && a >= 0 ? order.slice(Math.min(a, b), Math.max(a, b) + 1) : [id];
    const next = new Set(select.checked);
    for (const x of ids)
      if (on) next.add(x);
      else next.delete(x);
    anchor.current = id;
    select.onChange(next);
  }

  return (
    <section className="flex flex-col gap-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <h2 className="mr-auto font-semibold">Comments</h2>
        <Show when={items.length > 0} as="span" className="flex">
          <Arrange group={group} sort={sort} onGroup={setGroup} onSort={setSort} />
        </Show>
        <div ref={onActions} className="flex items-center" />
      </div>
      {/* The hint only before the first comment; + is just above, after "Comments" (MAS-230). */}
      <Show
        when={items.length > 0 || drafts.length > 0}
        className="flex flex-col gap-3"
        fallback={
          <p className="text-muted">
            No comments yet. Press +, then drag over what needs a change on the page.
          </p>
        }
      >
        {groups.map((g) => (
          <div key={g.key} className="flex flex-col gap-2">
            <h3 className="truncate text-xs text-muted" title={g.key}>
              {g.label}
            </h3>
            {/* Dragged by its handle, a row reorders the group; dropped, the comments take
                their new numbers (Motion's Reorder). */}
            <Reorder.Group
              axis="y"
              as="ul"
              values={dragging?.key === g.key ? dragging.ids : g.items.map((c) => c.id)}
              onReorder={(ids) => setDragging({ key: g.key, ids })}
              className="flex flex-col gap-2"
            >
              {(dragging?.key === g.key
                ? dragging.ids
                    .map((id) => g.items.find((c) => c.id === id))
                    .filter((c): c is CommentView => !!c)
                : g.items
              ).map((c) => (
                <Row
                  key={c.id}
                  comment={c}
                  user={user}
                  // Grouped by page, the group says it; by size, the page tells them apart.
                  detail={group === 'page' ? undefined : pageTitle(c)}
                  onShow={canShow(c) && (() => open(c))}
                  onDropped={() => dropped(g.items)}
                  check={
                    select && {
                      on: select.checked.has(c.id),
                      onChange: (on, shift) => check(c.id, on, shift),
                    }
                  }
                />
              ))}
            </Reorder.Group>
          </div>
        ))}
        <Show when={drafts.length > 0} className="flex flex-col gap-2">
          <h3 className="text-xs text-muted">{i18n.t('list.drafts')}</h3>
          <ul className="flex flex-col gap-2">
            <For each={drafts} by={(c) => c.id} as="li" className="list-none">
              {(c) => (
                <CommentRow
                  comment={c}
                  user={user}
                  ended={!!select}
                  onShow={canShow(c) && (() => open(c))}
                />
              )}
            </For>
          </ul>
        </Show>
      </Show>
    </section>
  );
}

/** The filter icon: one dropdown to group (UC-27, UC-28) and to sort (UC-29, UC-30). */
function Arrange({
  group,
  sort,
  onGroup,
  onSort,
}: {
  group: GroupBy;
  sort: SortBy;
  onGroup: (g: GroupBy) => void;
  onSort: (s: SortBy) => void;
}) {
  const item = (id: string, label: string, on: boolean) => (
    <Dropdown.Item id={id} textValue={label}>
      <Label>{label}</Label>
      {on && <Check size={16} className="ml-auto" />}
    </Dropdown.Item>
  );
  return (
    <Dropdown>
      <IconButton label={i18n.t('list.groupSort')} aria-label={i18n.t('list.groupSortLong')}>
        <ListFilter size={16} />
      </IconButton>
      <Dropdown.Popover placement="bottom end">
        <Dropdown.Menu
          onAction={(k) => {
            const [kind, value] = String(k).split(':');
            if (kind === 'group') onGroup(value as GroupBy);
            else onSort(value as SortBy);
          }}
        >
          <Dropdown.Section>
            <Header>{i18n.t('list.groupBy')}</Header>
            {item('group:page', i18n.t('list.page'), group === 'page')}
            {item('group:size', i18n.t('toolkit.screenSize'), group === 'size')}
          </Dropdown.Section>
          <Separator />
          <Dropdown.Section>
            <Header>{i18n.t('list.sortBy')}</Header>
            {item('sort:position', i18n.t('list.position'), sort === 'position')}
            {item('sort:order', i18n.t('list.order'), sort === 'order')}
          </Dropdown.Section>
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

/**
 * A comment's row, laid out like the open comment (board: comment-list): its pin's number, the
 * picture, the name and the time, ⋯; its first line; its screenshot. A click opens it in place.
 * Hovered, a draft's number makes way for the handle that reorders it.
 */
function Row({ onDropped, ...props }: Omit<RowProps, 'controls'> & { onDropped: () => void }) {
  const controls = useDragControls();
  return (
    <Reorder.Item
      value={props.comment.id}
      // Its place moves; the card below animates its own height (opening, closing).
      layout="position"
      dragListener={false}
      dragControls={controls}
      onDragEnd={onDropped}
      className="group/row list-none"
    >
      <CommentRow {...props} controls={controls} />
    </Reorder.Item>
  );
}

type RowProps = {
  comment: CommentView;
  user?: User;
  /** The ended session: a checkbox in place of its number, and no reordering. */
  check?: { on: boolean; onChange: (on: boolean, shift: boolean) => void };
  detail?: string;
  /** `false`: its page can't show it. */
  onShow: (() => void) | false;
  /** Its reorder handle's; unset: not reordered here. */
  controls?: ReturnType<typeof useDragControls>;
  /** false: its number is left out (the chat). */
  numbered?: boolean;
  /** The ended session, for an AI draft: an unchecked checkbox validates it. */
  ended?: boolean;
};

/**
 * One comment's card, wherever comments are listed: the Comments tab, its Drafts group, the chat.
 * An AI draft has one action, its check (or, in the ended session, its checkbox), and no number.
 */
export function CommentRow({
  comment: c,
  user,
  detail,
  onShow,
  check,
  controls,
  numbered = true,
  ended = false,
}: RowProps) {
  const draft = c.status === 'draft';
  const ai = isAiDraft(c);
  const [open, setOpen] = useState<'view' | 'edit'>();
  const [error, setError] = useState('');
  const title = c.content.text.split('\n')[0] ?? '';
  const validate = () =>
    void validateComment(c.id).catch((e: Error) =>
      setError(i18n.t('settings.saveFailed', [e.message])),
    );
  const box = ai
    ? ended && (
        <RowCheck
          on={false}
          label={i18n.t('list.validateIt', [title])}
          onChange={(on) => on && validate()}
        />
      )
    : check &&
      draft && (
        <RowCheck
          on={check.on}
          label={i18n.t('list.check', [c.sequence_number])}
          onChange={check.onChange}
        />
      );
  // Reordered by its handle while the session is in progress, a draft only.
  const movable = !!controls && draft && !check && !ai;
  // An AI draft opens to be read (never to be edited); its check stays its one action.
  const openIt = (mode: 'view' | 'edit') => setOpen(ai ? 'view' : mode);
  const checkIt = ai && !ended && (
    <IconButton label={i18n.t('list.validateIt', [title])} onPress={validate}>
      <Check size={16} />
    </IconButton>
  );
  // Opened in place, to read or to edit: a new one each time, so editing starts afresh.
  const opened = (mode: 'view' | 'edit') => (
    <CommentItem
      comment={c}
      startEditing={mode === 'edit'}
      onClose={() => setOpen(undefined)}
      onShow={onShow}
      // In the chat, no number, opened or not.
      lead={box || (numbered ? undefined : <span />)}
      check={ai ? checkIt || <></> : undefined}
    />
  );
  // The reviewer's own words first; the issue title is for Linear.
  const time = c.issue?.external_id
    ? i18n.t('comment.sentAs', [c.issue.external_id])
    : ago(c.created_at);
  return (
    <Resize
      as={MotionCard}
      // In style, so Motion keeps the corners round while the height changes.
      style={{ borderRadius: cssVar('--pp-radius-small') }}
      className={rowCardClass({ open: !!open })}
    >
      {/* Only moved, never stretched, while the card changes height. */}
      <Keep>
        {/* Closed, opened, or opened to edit: each fades into the other. */}
        <Variant
          value={open ?? 'closed'}
          className="flex flex-col gap-0.5"
          views={{
            view: () => opened('view'),
            edit: () => opened('edit'),
            closed: () => (
              <>
                <div className="flex items-center gap-2">
                  {/* Its pin's number; hovered, the handle that reorders it (drafts only). */}
                  <span className="grid w-8 flex-none place-items-center">
                    {box ||
                      (numbered && !ai && (
                        <span className={leadClass({ movable })}>
                          <Lead comment={c} />
                        </span>
                      ))}
                    {movable && (
                      // No tooltip: the grab cursor says it (the user's choice).
                      <button
                        type="button"
                        aria-label={i18n.t('list.reorder', [c.sequence_number])}
                        className="hidden cursor-grab touch-none text-muted group-hover/row:grid active:cursor-grabbing"
                        onPointerDown={(e) => controls?.start(e)}
                      >
                        <GripVertical size={16} />
                      </button>
                    )}
                  </span>
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                    aria-label={i18n.t('list.open', [c.sequence_number, title])}
                    onClick={() => openIt('view')}
                  >
                    <AuthorPicture agent={c.agent} user={user} size={24} />
                    <span className="truncate font-medium">{authorName(c.agent, user)}</span>
                    <span className="flex-none text-xs text-muted">{time}</span>
                  </button>
                  {/* Says the row opens, beside its menu (a click anywhere on it opens it too). */}
                  <IconButton label={i18n.t('list.openComment')} onPress={() => openIt('view')}>
                    <ChevronDown size={16} />
                  </IconButton>
                  <Show when={checkIt} as="span" className="flex">
                    {checkIt}
                  </Show>
                  <Show when={draft && !ai} as="span" className="flex">
                    <CommentMenu
                      id={c.id}
                      onShow={onShow}
                      // A comment written by an agent isn't edited (board: Wireframing rules).
                      onEdit={c.agent ? undefined : () => openIt('edit')}
                      onError={setError}
                    />
                  </Show>
                  <Show when={c.status === 'unconfirmed'}>
                    <Sending />
                  </Show>
                </div>
                <button
                  type="button"
                  tabIndex={-1}
                  className={titleClass({ draft })}
                  onClick={() => openIt('view')}
                >
                  {title}
                </button>
                <div className="mt-1 flex items-center gap-2 pl-[72px]">
                  {/* Its own button: it opens the screenshot full size. */}
                  <SavedThumbnail
                    commentId={c.id}
                    alt={i18n.t('list.screenshot', [c.sequence_number])}
                  />
                  <Show when={detail} as="span" className="truncate text-xs text-muted">
                    {detail}
                  </Show>
                </div>
                <Show when={c.status === 'unconfirmed'} as="span" className="pl-[72px] text-xs">
                  <Tag warning>{i18n.t('list.unconfirmed')}</Tag>
                </Show>
                <Show when={error} as="p" role="alert" className="pl-[72px] text-xs text-danger">
                  {error}
                </Show>
              </>
            ),
          }}
        />
      </Keep>
    </Resize>
  );
}

/**
 * A row's checkbox, black when checked as the panel's chosen toggles. Its change
 * carries no event: the Shift key is read as the click or the key comes.
 */
function RowCheck({
  on,
  label,
  onChange,
}: {
  on: boolean;
  label: string;
  onChange: (on: boolean, shift: boolean) => void;
}) {
  const shift = useRef(false);
  return (
    <span
      className="grid"
      onPointerDownCapture={(e) => (shift.current = e.shiftKey)}
      onKeyDownCapture={(e) => (shift.current = e.shiftKey)}
    >
      <Checkbox
        isSelected={on}
        aria-label={label}
        onChange={(v) => onChange(v, shift.current)}
        className="[--accent-foreground:var(--background)] [--accent:var(--foreground)]"
      >
        <Checkbox.Content>
          <Checkbox.Control>
            <Checkbox.Indicator />
          </Checkbox.Control>
        </Checkbox.Content>
      </Checkbox>
    </span>
  );
}

/** The card, as a Motion element: it animates its height when a row opens or closes. */
const MotionCard = motion.create(Card);

/** A row's card: shaded on hover while closed. */
const rowCardClass = tv({
  base: 'p-2',
  variants: { open: { true: '', false: 'hover:bg-default/40' } },
});
/** The pin's number: a draft's gives way to the reorder handle on hover. */
const leadClass = tv({ variants: { movable: { true: 'group-hover/row:hidden', false: '' } } });
/** A row's title: muted once sent. */
const titleClass = tv({
  base: 'cursor-pointer truncate pl-[72px] text-left',
  variants: { draft: { true: '', false: 'text-muted' } },
});
const tagClass = tv({
  base: 'rounded bg-default/40 px-1.5 py-0.5',
  variants: { warning: { true: 'text-warning', false: '' } },
});

const Tag = ({ children, warning }: { children: string; warning?: boolean }) => (
  <span className={tagClass({ warning: !!warning })}>{children}</span>
);
