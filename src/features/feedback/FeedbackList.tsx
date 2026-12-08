import { Check, Ellipsis, GripVertical, ListFilter } from 'lucide-react';
import { Reorder, useDragControls } from 'motion/react';
import { Hint, IconButton } from '@/components/IconButton';
import { Card, Dropdown, Header, Label, Separator } from '@heroui/react';
import { useEffect, useRef, useState } from 'react';
import {
  deleteComment,
  getMedia,
  getUser,
  MEDIA_TYPE,
  renumberComments,
  saveMedia,
  updateComment,
  type CommentView,
} from '@/lib/db';
import { cropScreenshot } from '@/features/selection/crop';
import {
  REVEAL_COMMENT_KEY,
  VIEWS_KEY,
  type FromPage,
  type RevealCommentRequest,
  type View,
} from '@/lib/messages';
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
  const [current, setCurrent] = useState<string>();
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
    const read = () =>
      void browser.storage.session.get(VIEWS_KEY).then((v) => {
        const screen = (v[VIEWS_KEY] as Record<string, View> | undefined)?.[tab.id]?.screen;
        setCurrent(screen && screenOf({ viewport_width: 0, viewport_height: 0, screen }));
      });
    read();
    const onChanged = (changes: Record<string, unknown>) => VIEWS_KEY in changes && read();
    browser.storage.session.onChanged.addListener(onChanged);
    return () => browser.storage.session.onChanged.removeListener(onChanged);
  }, [tab]);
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

/** The comments of a session (UC-26 to UC-30). Read only: a comment is changed from its pin. */
export function FeedbackList({
  items,
  onActions,
}: {
  items: CommentView[];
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
  const pendingEdit = useRef(false);

  const reveal = (c: CommentView, tabId: number, edit = false) =>
    void browser.tabs
      .sendMessage(tabId, { type: 'pinpoint:reveal', id: c.id, edit })
      .then((found: boolean) => found || recheck(), recheck);

  /** `edit`: the ⋯ menu's Edit, the card opens with the comment being edited. */
  function open(c: CommentView, edit = false) {
    if (tab && pageOf(c) === tab.page) {
      if (c.element && !gone.has(c.id)) reveal(c, tab.id, edit);
      return;
    }
    if (!c.page_url) return;
    pendingEdit.current = edit;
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
      const stored = await browser.storage.session.get(REVEAL_COMMENT_KEY);
      const request = stored[REVEAL_COMMENT_KEY] as RevealCommentRequest | undefined;
      const c = request && items.find((i) => i.id === request.id);
      if (!request || !c) return;
      // Another window's request: its own panel takes it (MAS-249).
      if (request.windowId && request.windowId !== (await browser.windows.getCurrent()).id) return;
      await browser.storage.session.remove(REVEAL_COMMENT_KEY);
      if (Date.now() - request.at < 15_000) openRef.current(c);
    };
    void take();
    const onChanged = (changes: Record<string, unknown>) =>
      REVEAL_COMMENT_KEY in changes && void take();
    browser.storage.session.onChanged.addListener(onChanged);
    return () => browser.storage.session.onChanged.removeListener(onChanged);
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
        .sendMessage(tab.id, { type: 'pinpoint:reveal', id: pending.id, edit: pendingEdit.current })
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
        groupComments(items, group, sort).map((g) => (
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
                  // The reviewer's own words first; the issue title is for Linear.
                  title={c.content.text.split('\n')[0] ?? ''}
                  // Grouped by page, the group says it; by size, the page tells them apart.
                  detail={group === 'page' ? undefined : pageTitle(c)}
                  onOpen={() => open(c)}
                  // Its card opens from its pin: none when its element is gone from the page.
                  onEdit={
                    c.element && !(tab && pageOf(c) === tab.page && gone.has(c.id))
                      ? () => open(c, true)
                      : undefined
                  }
                  onDropped={() => dropped(g.items)}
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
 * A row opens its comment: on the page shown, its pin scrolls into view and opens; on another
 * page, that page opens first. Its # is its order; hovered, a draft's # makes way for the handle
 * that reorders it. Its ⋯ menu edits it (in its card on the page) or deletes it.
 */
function Row({
  comment: c,
  title,
  detail,
  onOpen,
  onEdit,
  onDropped,
}: {
  comment: CommentView;
  title: string;
  detail?: string;
  onOpen: () => void;
  /** None: its card can't open (its element is gone from the page). */
  onEdit?: () => void;
  onDropped: () => void;
}) {
  const controls = useDragControls();
  const draft = c.status === 'draft';
  const [answersOpen, setAnswersOpen] = useState(false);
  // Delete asks in the menu itself, as in the card: a second press deletes.
  const [sure, setSure] = useState<number>();
  const answers = c.answers.length;
  return (
    <Reorder.Item
      value={c.id}
      dragListener={false}
      dragControls={controls}
      onDragEnd={onDropped}
      className="group/row list-none"
    >
      <Card className="gap-1 rounded-lg p-2 hover:bg-default/40">
        <div className="flex items-center gap-2">
          {/* Its order; hovered, the handle that reorders it (drafts only: a sent one keeps its #). */}
          <span className="grid w-8 flex-none place-items-center">
            <span
              className={`rounded bg-default/50 px-1 text-xs font-medium tabular-nums text-muted ${draft ? 'group-hover/row:hidden' : ''}`}
            >
              #{c.sequence_number}
            </span>
            {draft && (
              <Hint plain label="Drag to reorder">
                <button
                  type="button"
                  aria-label={`Reorder comment ${c.sequence_number}`}
                  className="hidden cursor-grab touch-none text-muted group-hover/row:grid active:cursor-grabbing"
                  onPointerDown={(e) => controls.start(e)}
                >
                  <GripVertical size={16} />
                </button>
              </Hint>
            )}
          </span>
          {/* Its own button: it opens the screenshot full size. */}
          <SavedThumbnail commentId={c.id} alt={`Screenshot of comment ${c.sequence_number}`} />
          <button
            type="button"
            className="min-w-0 flex-1 cursor-pointer text-left"
            aria-label={`Show comment ${c.sequence_number} on its page: ${title}`}
            onClick={onOpen}
          >
            <span className="block truncate">{title}</span>
            <span className="block truncate text-xs text-muted">
              {detail && `${detail} · `}
              {ago(c.created_at)}
            </span>
          </button>
          {draft && (
            <Dropdown onOpenChange={(o) => o || setSure(undefined)}>
              <IconButton label="More actions">
                <Ellipsis size={16} />
              </IconButton>
              <Dropdown.Popover placement="bottom end">
                <Dropdown.Menu
                  onAction={(k) => {
                    if (k === 'edit') return onEdit?.();
                    if (sure === undefined) return setSure(Date.now());
                    if (Date.now() - sure < 500) return; // the same double-click
                    void deleteComment(c.id);
                  }}
                >
                  <Dropdown.Item id="edit" textValue="Edit" isDisabled={!onEdit}>
                    <Label>Edit</Label>
                  </Dropdown.Item>
                  <Dropdown.Item
                    id="delete"
                    textValue="Delete"
                    variant="danger"
                    shouldCloseOnSelect={sure !== undefined}
                  >
                    <Label>{sure === undefined ? 'Delete' : 'Delete, sure?'}</Label>
                  </Dropdown.Item>
                </Dropdown.Menu>
              </Dropdown.Popover>
            </Dropdown>
          )}
        </div>
        {/* Its answers: a count that opens them. */}
        {answers > 0 && (
          <div className="pl-[88px] text-xs">
            <button
              type="button"
              className="cursor-pointer text-muted hover:text-foreground"
              aria-expanded={answersOpen}
              onClick={() => setAnswersOpen(!answersOpen)}
            >
              {answers} {answers === 1 ? 'answer' : 'answers'}
            </button>
            {answersOpen && (
              <ul className="mt-1 flex flex-col gap-1 border-l border-default pl-2">
                {c.answers.map((a) => (
                  <li key={a.id} className="truncate">
                    {a.content.text.split('\n')[0]}{' '}
                    <span className="text-muted">· {ago(a.created_at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {(c.status === 'unconfirmed' || c.issue?.url) && (
          <span className="flex flex-wrap gap-2 pl-[88px] text-xs">
            {c.status === 'unconfirmed' && (
              <Tag warning>Not confirmed: the issue may exist in Linear</Tag>
            )}
            {c.issue?.url && (
              <a className="underline" href={c.issue.url} target="_blank" rel="noreferrer">
                {c.issue.external_id}
              </a>
            )}
          </span>
        )}
      </Card>
    </Reorder.Item>
  );
}

const Tag = ({ children, warning }: { children: string; warning?: boolean }) => (
  <span className={`rounded bg-default/40 px-1.5 py-0.5 ${warning ? 'text-warning' : ''}`}>
    {children}
  </span>
);
