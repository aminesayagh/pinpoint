// The session's comments drawn as pins on a page (UC-74). The toolkit draws the session in
// progress on its own tab, with or without the side panel (MAS-289); the side panel draws a
// session shown while none is in progress (an ended one, to edit from its pins). One of them only:
// two senders would replace each other's pins, closing an open card.
import { useEffect, useState } from 'react';
import {
  getMedia,
  getUser,
  MEDIA_TYPE,
  saveMedia,
  updateComment,
  type CommentView,
} from '@/lib/db';
import { cropScreenshot } from '@/features/selection/crop';
import { pinsGone, useStored, views } from '@/lib/store';
import type { FromPage } from '@/lib/messages';
import { useLive } from '@/lib/useLive';
import { pageOf, screenOf, sizeLabel } from './organize';

export type PageTab = { id: number; page: string };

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

/**
 * Draws `items` of the tab's page as pins when `draw`, and tells which ones have lost their
 * element (UC-26). Asked again when the page, the comments or a failed reveal change; the pins go
 * away when the drawer goes. A comment made at another screen size is never called gone: its
 * element may only exist at that size. Not drawing, it reads what the drawer found (`pinsGone`).
 */
export function usePins(items: CommentView[], tab: PageTab | undefined, draw: boolean) {
  const user = useLive(getUser).value;
  const [answer, setAnswer] = useState<{ tab: PageTab; ids: Set<string> }>();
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
    if (!draw) return;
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
  }, [ids, draw]);
  useEffect(() => {
    if (!tab || !draw) return;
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
          if (!live) return;
          setAnswer({ tab, ids: new Set(ids) });
          // For the side panel, which shows the same comments without drawing them.
          void pinsGone
            .getValue()
            .then((all) => pinsGone.setValue({ ...all, [tab.id]: ids }))
            .catch(() => {});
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
  }, [items, tab, asked, user, current, recorded, draw]);
  // The pins go only when the drawer closes or the tab changes. Clearing them on each change of
  // the comments closed the open card (a reply sent from it, for one).
  useEffect(() => {
    if (!tab || !draw) return;
    return () =>
      void browser.tabs.sendMessage(tab.id, { type: 'pinpoint:pins', pins: [] }).catch(() => {});
  }, [tab, draw]);
  // A rectangle resized on the page: saved with its comment.
  useEffect(() => {
    if (!draw) return;
    const onMessage = (m: FromPage, sender: Browser.runtime.MessageSender) => {
      if (!tab || sender.tab?.id !== tab.id) return;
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
  }, [items, tab, draw]);
  const found = useStored(pinsGone);
  const gone = draw
    ? answer && answer.tab === tab
      ? answer.ids
      : new Set<string>()
    : new Set(tab ? (found?.[tab.id] ?? []) : []);
  return { gone, recheck: () => ask((n) => n + 1) };
}
