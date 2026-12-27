import { i18n } from '#i18n';
import { cssVar } from '@/lib/cssVar';
import { Check, GripVertical, ListFilter } from 'lucide-react';
import { motion, Reorder, useDragControls } from 'motion/react';
import { IconButton } from '@/components/IconButton';
import { For, Keep, Resize, Show, Variant } from '@/components/Show';
import { Card, Checkbox, Dropdown, Header, Label, Separator, tv } from '@/components/ui';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { isAiDraft, renumberComments, validateComment, type CommentView } from '@/lib/db';
import { toTab } from '@/lib/messages';
import { usePins, type PageTab } from './usePins';
import { groupComments, pageKey, pageOf, pageTitle, type GroupBy, type SortBy } from './organize';
import { CommentItem } from './CommentItem';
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
 * into view and opens; on another page, that page opens first. `pins`: as for FeedbackList.
 * One list at a time draws them: the comments or the chat, whichever tab is shown.
 */
export function useShowOnPage(items: CommentView[], pins: 'toolkit' | 'draw' | 'none') {
  const tab = useActivePage();
  const { gone, recheck } = usePins(items, tab, pins === 'draw');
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
  filterSlot,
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
  /** MAS-254, the ended session: each unsent comment has a checkbox, after its ⋯. */
  select?: { checked: Set<string>; onChange: (checked: Set<string>) => void };
  /** On the tabs' line, the place for the filter (SessionTabs). */
  filterSlot?: HTMLElement | null;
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
    // Put back where it was (Esc): nothing to save, and the sort stays.
    if (ids.join() === list.map((c) => c.id).join()) return setDragging(undefined);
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
    <section className="flex flex-col text-sm">
      {filterSlot &&
        items.length > 0 &&
        createPortal(
          <Arrange group={group} sort={sort} onGroup={setGroup} onSort={setSort} />,
          filterSlot,
        )}
      {/* The hint only before the first comment: + is just above, on the tabs' line (MAS-230).
          Paused or ended, there is no +: Continue review, in the header, brings it back. */}
      <Show
        when={items.length > 0 || drafts.length > 0}
        className="flex flex-col gap-large"
        fallback={<p className="text-muted">{i18n.t(select ? 'list.emptyEnded' : 'list.empty')}</p>}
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
                <CommentRow comment={c} ended={!!select} onShow={canShow(c) && (() => open(c))} />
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
 * A comment's row in a group of the list: its card, reordered by its handle (hovered, a draft's
 * picture makes way for it).
 */
function Row({ onDropped, ...props }: Omit<RowProps, 'controls'> & { onDropped: () => void }) {
  const controls = useDragControls();
  const [moving, setMoving] = useState(false);
  // While the session is in progress, a draft only: the others can't be taken, by mouse or keys.
  const movable = props.comment.status === 'draft' && !props.check;
  return (
    <Reorder.Item
      value={props.comment.id}
      // Its place moves; the card below animates its own height (opening, closing).
      layout="position"
      dragListener={false}
      dragControls={controls}
      onDragStart={() => setMoving(true)}
      onDragEnd={() => (setMoving(false), onDropped())}
      // Motion moves it with the keyboard too (Space, the arrows, Space or Esc), but only tells the
      // new order. Saved once the key is up: by then Esc has put the order back.
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget || e.repeat) return;
        // Not taken: Motion leaves alone a key already used.
        if (e.key === ' ' && !movable) e.preventDefault();
        else if (e.key === ' ') setMoving(!moving);
        if (e.key === 'Escape') setMoving(false);
      }}
      onKeyUp={(e) => {
        if (e.target === e.currentTarget && !moving) onDropped();
      }}
      onBlur={(e) => {
        if (e.target !== e.currentTarget) return;
        setMoving(false);
        onDropped();
      }}
      // Motion has one tab stop per group, the arrows go on from it: a sent comment keeps its own,
      // or the drafts after it are out of reach. Ended, nothing moves: no stop at all.
      {...(props.check && { tabIndex: undefined })}
      // Its card is lifted while it moves (rowCardClass).
      data-moving={moving || undefined}
      className="group/row list-none rounded-card outline-none focus-visible:ring-2 focus-visible:ring-focus"
    >
      <CommentRow {...props} controls={movable ? controls : undefined} />
    </Reorder.Item>
  );
}

type RowProps = {
  comment: CommentView;
  /** The ended session: its checkbox after ⋯, and no reordering. */
  check?: { on: boolean; onChange: (on: boolean, shift: boolean) => void };
  detail?: string;
  /** `false`: its page can't show it. */
  onShow: (() => void) | false;
  /** Its reorder handle's; unset: not reordered here. */
  controls?: ReturnType<typeof useDragControls>;
  /** The ended session, for an AI draft: an unchecked checkbox validates it. */
  ended?: boolean;
  /** Shown open from the start (the design's story). */
  startOpen?: boolean;
  /** Its comment or one of its answers, edited from the start (the design's story). */
  startEditing?: string;
};

/**
 * One comment's card, wherever comments are listed: the Comments tab, its Drafts group, the chat
 * (CommentItem, closed or open in place). An AI draft has one action, its check (or, in the ended
 * session, its checkbox).
 */
export function CommentRow({
  comment: c,
  detail,
  onShow,
  check,
  controls,
  ended = false,
  startEditing,
  startOpen = !!startEditing,
}: RowProps) {
  const draft = c.status === 'draft';
  const ai = isAiDraft(c);
  const [open, setOpen] = useState(startOpen);
  const [editing, setEditing] = useState(startEditing);
  const [error, setError] = useState('');
  const title = c.content.text.split('\n')[0] ?? '';
  const validate = () =>
    void validateComment(c.id).catch((e: Error) =>
      setError(i18n.t('settings.saveFailed', [e.message])),
    );
  const validateTool = ai ? (
    ended ? (
      <RowCheck
        on={false}
        label={i18n.t('list.validateIt', [title])}
        onChange={(on) => on && validate()}
      />
    ) : (
      <IconButton label={i18n.t('list.validateIt', [title])} onPress={validate}>
        <Check size={16} />
      </IconButton>
    )
  ) : undefined;
  const select =
    !ai && check && draft ? (
      <RowCheck on={check.on} label={i18n.t('list.check', [title])} onChange={check.onChange} />
    ) : undefined;
  const handle = controls && (
    // No tooltip: the grab cursor says it (the user's choice).
    <button
      type="button"
      // The mouse's only: with the keyboard, the row itself is moved.
      tabIndex={-1}
      aria-label={i18n.t('list.reorder', [title])}
      className="hidden size-(--pp-size-picture) cursor-grab touch-none place-items-center text-muted group-hover/row:grid group-focus-visible/row:grid active:cursor-grabbing"
      onPointerDown={(e) => controls.start(e)}
    >
      <GripVertical size={16} />
    </button>
  );
  const item = (opened: boolean) => (
    <CommentItem
      comment={c}
      open={opened}
      onOpen={() => setOpen(true)}
      onClose={() => (setOpen(false), setEditing(undefined))}
      onShow={onShow}
      editing={editing}
      // Edit from the closed card's menu opens it.
      onEdit={(id) => (setEditing(id), id && setOpen(true))}
      validate={validateTool}
      select={select}
      handle={handle}
      detail={detail}
      error={error}
    />
  );
  return (
    <Resize
      as={MotionCard}
      // In style, so Motion keeps the corners round while the height changes.
      style={{ borderRadius: cssVar('--pp-radius-card') }}
      className={rowCardClass({ open })}
    >
      {/* Only moved, never stretched, while the card changes height. */}
      <Keep>
        {/* Closed or open: each fades into the other. */}
        <Variant
          value={open ? 'open' : 'closed'}
          views={{ open: () => item(true), closed: () => item(false) }}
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
    // In a cell the size of the header's buttons: centered on its row.
    <span
      className="grid size-(--pp-size-button) place-items-center"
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
          {/* Unchecked, a 1 px outline in muted (the theme's field border is 0 px and transparent). */}
          <Checkbox.Control className="border-muted [border-width:1px]">
            <Checkbox.Indicator />
          </Checkbox.Control>
        </Checkbox.Content>
      </Checkbox>
    </span>
  );
}

/** The card, as a Motion element: it animates its height when a row opens or closes. */
const MotionCard = motion.create(Card);

/**
 * A row's card: closed and able to open (CommentItem's data-whole), it is gray under
 * the mouse or the keyboard, as a proposal.
 */
const rowCardClass = tv({
  // More room under a last text or image; a field at the bottom keeps the same space all around.
  // Moved, it is lifted over the others, which it hides.
  base: 'p-small pb-medium group-data-moving/row:bg-surface group-data-moving/row:shadow-overlay has-data-[ends=field]:pb-small',
  variants: {
    open: {
      true: '',
      false: [
        'hover:bg-default has-data-whole:hover:bg-surface group-data-moving/row:hover:bg-surface',
        // On the gray, what is gray inside turns white: a button under the mouse, the initials.
        'hover:not-has-data-whole:*:[--default:var(--surface)]',
        // The keyboard inside it: the same look as the mouse.
        'has-focus-visible:bg-default has-focus-visible:has-data-whole:bg-surface',
        'has-focus-visible:not-has-data-whole:*:[--default:var(--surface)]',
        // The row itself chosen with the keyboard (Motion's Reorder makes it a tab stop).
        'group-focus-visible/row:not-has-data-whole:bg-default',
        'group-focus-visible/row:not-has-data-whole:*:[--default:var(--surface)]',
      ],
    },
  },
});
