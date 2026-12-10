import { Check, ChevronDown, GripVertical, ListFilter } from 'lucide-react';
import { motion, Reorder, useDragControls } from 'motion/react';
import { IconButton } from '@/components/IconButton';
import { Avatar } from '@/components/Avatar';
import { Card, Checkbox, Dropdown, Header, Label, Separator } from '@heroui/react';
import { useEffect, useRef, useState } from 'react';
import {
  getMedia,
  getUser,
  MEDIA_TYPE,
  renumberComments,
  saveMedia,
  updateComment,
  type CommentView,
  type User,
} from '@/lib/db';
import { cropScreenshot } from '@/features/selection/crop';
import { revealComment, useStored, views } from '@/lib/store';
import { type FromPage } from '@/lib/messages';
import { useLive } from '@/lib/useLive';
import { ago } from '@/lib/time';
import {
  groupComments,
  pageKey,
  pageOf,
  pageTitle,
  screenOf,
  sizeLabel,
  type GroupBy,
  type SortBy,
} from './organize';
import { SavedThumbnail } from './Thumbnail';
import { CommentItem, CommentMenu, Lead } from './CommentItem';

type Tab = { id: number; page: string };

/** A resized comment's screenshot, cut again from the page's screenshot taken at capture. */
async function recrop(c: CommentView, element: NonNullable<CommentView['element']>) {
  const area = element.area;
  const page = await getMedia(c.id, MEDIA_TYPE.page_screenshot);
  const shot = await getMedia(c.id, MEDIA_TYPE.element_screenshot);
  if (!area || !page || !shot) return;
  const rect = {
    x: element.x + area.x,
    y: element.y + area.y,
    width: area.width,
    height: area.height,
  };
  const cut = await cropScreenshot(page.file, rect, c.metadata.viewport_width);
  // A new image: uploaded again at the next sending.
  await saveMedia({ ...shot, file: cut.image_blob, url: undefined });
}

/** The page in the active tab, to know which rows can be shown on it. */
function useActivePage() {
  const [tab, setTab] = useState<Tab>();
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
 * Draws the session's comments of the active page as pins (UC-74), and tells which ones have lost
 * their element (UC-26). Asked again when the page, the comments or a failed reveal change; the
 * pins go away when the list closes. A comment made at another screen size is never called gone:
 * its element may only exist at that size.
 */
function usePins(items: CommentView[], tab?: Tab) {
  const user = useLive(getUser).value;
  const [answer, setAnswer] = useState<{ tab: Tab; ids: Set<string> }>();
  const [asked, ask] = useState(0);
  // The screen size the toolkit emulates on this tab: pins are drawn for it, and again when it
  // changes.
  const allViews = useStored(views);
  const screen = tab && allViews?.[tab.id]?.screen;
  const current = screen && screenOf({ viewport_width: 0, viewport_height: 0, screen });
  // MAS-239: the comments with a recorded box (a video): their rectangle can't be resized. Read
  // from their media, not stored twice.
  const [recorded, setRecorded] = useState<Set<string>>(() => new Set());
  const ids = items.map((c) => c.id).join();
  useEffect(() => {
    let live = true;
    void Promise.all(
      ids
        .split(',')
        .filter(Boolean)
        .map(async (id) => ((await getMedia(id, MEDIA_TYPE.video)) ? id : undefined)),
    ).then((found) => {
      if (!live) return;
      const next = new Set(found.filter((id) => id !== undefined));
      setRecorded((prev) => ([...prev].join() === [...next].join() ? prev : next));
    });
    return () => void (live = false);
  }, [ids]);
  useEffect(() => {
    if (!tab) return;
    const here = items.filter((c) => c.element && pageOf(c) === tab.page);
    let live = true;
    const author = user && { name: user.name, avatar_url: user.avatar_url };
    const pins = here.map((c) => ({
      id: c.id,
      n: c.sequence_number,
      selector: c.element!.selector,
      area: c.element!.area,
      size: { width: c.element!.width, height: c.element!.height },
      screen: screenOf(c.metadata),
      text: c.content.text.split('\n')[0],
      created_at: c.created_at,
      author,
      recorded: recorded.has(c.id),
    }));
    const check = () =>
      browser.tabs.sendMessage(tab.id, { type: 'pinpoint:pins', pins, current }).then(
        ({ found, width }: { found: boolean[]; width: number }) => {
          const ids = here
            .filter((c, i) => !found[i] && screenOf(c.metadata) === (current ?? sizeLabel(width)))
            .map((c) => c.id);
          if (live) setAnswer({ tab, ids: new Set(ids) });
        },
        () => live && setAnswer(undefined), // Pinpoint isn't on this page: nothing to tell
      );
    void check();
    // ponytail: one more look once a single-page app has drawn the route; a MutationObserver in
    // the page if this proves too short.
    const later = setTimeout(check, 1500);
    return () => {
      live = false;
      clearTimeout(later);
    };
  }, [items, tab, asked, user, current, recorded]);
  // The pins go only when the list closes or the tab changes. Clearing them on each change of
  // the comments closed the open card (a reply sent from it, for one).
  useEffect(() => {
    if (!tab) return;
    return () =>
      void browser.tabs.sendMessage(tab.id, { type: 'pinpoint:pins', pins: [] }).catch(() => {});
  }, [tab]);
  // A rectangle resized on the page: saved with its comment.
  useEffect(() => {
    const onMessage = (m: FromPage, sender: Browser.runtime.MessageSender) => {
      if (sender.tab?.id !== tab?.id) return;
      // The page (re)loaded and its script is ready: its pins now, not at the next change.
      if (m.type === 'pinpoint:here') return void ask((n) => n + 1);
      if (m.type !== 'pinpoint:area') return;
      const c = items.find((i) => i.id === m.id);
      // Deleted meanwhile: nothing to save; the pins are drawn again from the list.
      if (!c?.element) return;
      const element = { ...c.element, area: m.area };
      // Its screenshot is cut again to the new rectangle, from the page's screenshot taken at
      // capture (where the element stood then), as while writing. Saved first: the comment's
      // change then shows both.
      void recrop(c, element)
        .catch(() => {})
        .then(() => updateComment(c.id, { element }))
        .catch(() => ask((n) => n + 1));
    };
    browser.runtime.onMessage.addListener(onMessage);
    return () => browser.runtime.onMessage.removeListener(onMessage);
  }, [items, tab]);
  const gone = answer && answer.tab === tab ? answer.ids : new Set<string>();
  return { gone, recheck: () => ask((n) => n + 1) };
}

/**
 * The comments of a session (UC-26 to UC-30). A row opens its comment in place (MAS-255): its page
 * may be gone, the comment is read, edited and answered here.
 */
export function FeedbackList({
  items,
  onActions,
  select,
}: {
  items: CommentView[];
  /** MAS-254, the ended session: each unsent comment has a checkbox in place of its number. */
  select?: { checked: Set<string>; onChange: (checked: Set<string>) => void };
  /** The place for the session's +, after the filter. */
  onActions?: (el: HTMLElement | null) => void;
}) {
  const [group, setGroup] = useState<GroupBy>('page');
  const [sort, setSort] = useState<SortBy>('position');
  const tab = useActivePage();
  const { gone, recheck } = usePins(items, tab);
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
  const [pending, setPending] = useState<CommentView>();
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

  const reveal = (c: CommentView, tabId: number) =>
    void browser.tabs
      .sendMessage(tabId, { type: 'pinpoint:reveal', id: c.id })
      .then((found: boolean) => found || recheck(), recheck);

  /** Its pin can show: it has one, and its element isn't known gone from the page shown. */
  const canShow = (c: CommentView) =>
    !!c.element && (tab && pageOf(c) === tab.page ? !gone.has(c.id) : !!c.page_url);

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

  // A comment chosen in the toolkit's list (MAS-236): as if its row were pressed. The panel may
  // only be opening: the request waits in session storage, 15 s at most.
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  });
  const ready = !!tab;
  useEffect(() => {
    if (!ready) return;
    const take = async () => {
      const request = await revealComment.getValue();
      const c = request && items.find((i) => i.id === request.id);
      if (!request || !c) return;
      // Another window's request: its own panel takes it (MAS-249).
      if (request.windowId && request.windowId !== (await browser.windows.getCurrent()).id) return;
      await revealComment.removeValue();
      if (Date.now() - request.at < 15_000) openRef.current(c);
    };
    void take();
    return revealComment.watch(() => void take());
  }, [items, ready]);

  useEffect(() => {
    if (!pending) return;
    // Gives up after a while: a page that redirected elsewhere never shows the pin.
    const giveUp = setTimeout(() => setPending(undefined), 15_000);
    if (!tab || pageOf(pending) !== tab.page || !pending.element) return () => clearTimeout(giveUp);
    // Tried until the page has loaded and drawn its pins: a slow page takes a few seconds.
    let tries = 0;
    const t = setInterval(() => {
      void browser.tabs
        .sendMessage(tab.id, { type: 'pinpoint:reveal', id: pending.id })
        .then(
          (found: boolean) => found,
          () => false,
        )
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

  return (
    <section className="flex flex-col gap-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <h2 className="mr-auto font-semibold">Comments</h2>
        {items.length > 0 && (
          <Arrange group={group} sort={sort} onGroup={setGroup} onSort={setSort} />
        )}
        <div ref={onActions} className="flex items-center" />
      </div>
      {!items.length ? (
        // Only before the first comment; + is just above, after "Comments" (MAS-230).
        <p className="text-muted">
          No comments yet. Press +, then drag over what needs a change on the page.
        </p>
      ) : (
        groups.map((g) => (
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
        ))
      )}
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
      <IconButton label="Group and sort" aria-label="Group and sort the comments">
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
            <Header>Group by</Header>
            {item('group:page', 'Page', group === 'page')}
            {item('group:size', 'Screen size', group === 'size')}
          </Dropdown.Section>
          <Separator />
          <Dropdown.Section>
            <Header>Sort by</Header>
            {item('sort:position', 'Position', sort === 'position')}
            {item('sort:order', 'Order', sort === 'order')}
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
function Row({
  comment: c,
  user,
  detail,
  onShow,
  onDropped,
  check,
}: {
  comment: CommentView;
  user?: User;
  /** The ended session: a checkbox in place of its number, and no reordering. */
  check?: { on: boolean; onChange: (on: boolean, shift: boolean) => void };
  detail?: string;
  /** `false`: its page can't show it. */
  onShow: (() => void) | false;
  onDropped: () => void;
}) {
  const controls = useDragControls();
  const draft = c.status === 'draft';
  const [open, setOpen] = useState<'view' | 'edit'>();
  const [error, setError] = useState('');
  const box = check && draft && (
    <RowCheck
      on={check.on}
      label={`Check comment ${c.sequence_number}`}
      onChange={check.onChange}
    />
  );
  // Reordered by its handle while the session is in progress, a draft only.
  const movable = draft && !check;
  // The reviewer's own words first; the issue title is for Linear.
  const title = c.content.text.split('\n')[0] ?? '';
  const time = c.issue?.external_id ? `Sent · ${c.issue.external_id}` : ago(c.created_at);
  return (
    <Reorder.Item
      value={c.id}
      // Its place moves; the card below animates its own height (opening, closing).
      layout="position"
      dragListener={false}
      dragControls={controls}
      onDragEnd={onDropped}
      className="group/row list-none"
    >
      <MotionCard
        layout
        transition={RESIZE}
        // In style, so Motion keeps the corners round while the height changes.
        style={{ borderRadius: 8 }}
        className={`p-2 ${open ? '' : 'hover:bg-default/40'}`}
      >
        {/* Only moved, never stretched, while the card changes height. */}
        <motion.div layout="position" transition={RESIZE} className="flex flex-col gap-0.5">
          {open ? (
            <CommentItem
              key={open}
              comment={c}
              startEditing={open === 'edit'}
              onClose={() => setOpen(undefined)}
              onShow={onShow}
              lead={box || undefined}
            />
          ) : (
            <>
              <div className="flex items-center gap-2">
                {/* Its pin's number; hovered, the handle that reorders it (drafts only). */}
                <span className="grid w-8 flex-none place-items-center">
                  {box || (
                    <span className={movable ? 'group-hover/row:hidden' : ''}>
                      <Lead comment={c} />
                    </span>
                  )}
                  {movable && (
                    // No tooltip: the grab cursor says it (the user's choice).
                    <button
                      type="button"
                      aria-label={`Reorder comment ${c.sequence_number}`}
                      className="hidden cursor-grab touch-none text-muted group-hover/row:grid active:cursor-grabbing"
                      onPointerDown={(e) => controls.start(e)}
                    >
                      <GripVertical size={16} />
                    </button>
                  )}
                </span>
                <button
                  type="button"
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                  aria-label={`Open comment ${c.sequence_number}: ${title}`}
                  onClick={() => setOpen('view')}
                >
                  <Avatar name={user?.name} url={user?.avatar_url} size={24} />
                  <span className="truncate font-medium">{user?.name ?? 'You'}</span>
                  <span className="flex-none text-xs text-muted">{time}</span>
                </button>
                {/* Says the row opens, beside its menu (a click anywhere on it opens it too). */}
                <IconButton label="Open the comment" onPress={() => setOpen('view')}>
                  <ChevronDown size={16} />
                </IconButton>
                {draft && (
                  <CommentMenu
                    id={c.id}
                    onShow={onShow}
                    onEdit={() => setOpen('edit')}
                    onError={setError}
                  />
                )}
              </div>
              <button
                type="button"
                tabIndex={-1}
                className={`cursor-pointer truncate pl-[72px] text-left ${draft ? '' : 'text-muted'}`}
                onClick={() => setOpen('view')}
              >
                {title}
              </button>
              <div className="mt-1 flex items-center gap-2 pl-[72px]">
                {/* Its own button: it opens the screenshot full size. */}
                <SavedThumbnail
                  commentId={c.id}
                  alt={`Screenshot of comment ${c.sequence_number}`}
                />
                {detail && <span className="truncate text-xs text-muted">{detail}</span>}
              </div>
              {c.status === 'unconfirmed' && (
                <span className="pl-[72px] text-xs">
                  <Tag warning>Not confirmed: the issue may exist in Linear</Tag>
                </span>
              )}
              {error && (
                <p role="alert" className="pl-[72px] text-xs text-danger">
                  {error}
                </p>
              )}
            </>
          )}
        </motion.div>
      </MotionCard>
    </Reorder.Item>
  );
}

/**
 * A row's checkbox (HeroUI), black when checked as the panel's chosen toggles. HeroUI's change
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

/** HeroUI's card, as a Motion element: it animates its height when a row opens or closes. */
const MotionCard = motion.create(Card);
const RESIZE = { duration: 0.18, ease: [0.2, 0.8, 0.2, 1] as const };

const Tag = ({ children, warning }: { children: string; warning?: boolean }) => (
  <span className={`rounded bg-default/40 px-1.5 py-0.5 ${warning ? 'text-warning' : ''}`}>
    {children}
  </span>
);
