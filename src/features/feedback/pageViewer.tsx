// A media clicked in the side panel opens over the reviewed page, in the page's viewer frame
// (entrypoints/viewer): the panel stays usable beside it. Where Pinpoint can't show (Chrome's own
// pages, the Web Store, a page gone), or the images are too large for one message, it opens in the
// panel as before.
import { createContext, useEffect, useRef, type ReactNode } from 'react';
import { toTab, viewerLine, MAX_IMAGES_BYTES } from '@/lib/messages';
import { MSG } from '@/lib/messageNames';
import { viewerPlace } from '@/lib/series';
import { toDataUrl } from './PastedImages';

/** What the viewer shows: a saved comment, read by its id, or images not saved yet. */
export interface ViewerSource {
  commentId?: string;
  screenshot?: boolean;
  /** Not saved yet (a reply, an edit): sent with the opening. */
  images?: Blob[];
}

/** Opens `source` on `index` over the page; false: it couldn't, the panel shows it itself. */
type OverPage = (source: ViewerSource, index: number, square: HTMLElement) => Promise<boolean>;

/** Set in the side panel only: the frames on the page open their own viewer. */
export const PageViewerContext = createContext<OverPage | undefined>(undefined);

export function PageViewerProvider({ children }: { children: ReactNode }) {
  // The one viewer open, if any: its line, and the square to give the focus back to.
  const open = useRef<
    { tab: number; line: ReturnType<typeof viewerLine>; square: HTMLElement } | undefined
  >(undefined);
  const close = (focus: boolean) => {
    const o = open.current;
    if (!o) return;
    open.current = undefined;
    o.line.close();
    if (focus) o.square.focus();
  };

  useEffect(() => {
    // Esc in the panel closes the viewer on the page first (and nothing else).
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !open.current) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      close(true);
    };
    // Another tab, or another page in it: the viewer goes.
    const onActivated = () => close(false);
    const onUpdated = (id: number, info: Browser.tabs.OnUpdatedInfo) =>
      id === open.current?.tab && info.url && close(false);
    window.addEventListener('keydown', onKey, true);
    browser.tabs.onActivated.addListener(onActivated);
    browser.tabs.onUpdated.addListener(onUpdated);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      browser.tabs.onActivated.removeListener(onActivated);
      browser.tabs.onUpdated.removeListener(onUpdated);
      close(false);
    };
  }, []);

  const overPage: OverPage = async (source, index, square) => {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (tab?.id === undefined) return false;
    const bytes = (source.images ?? []).reduce((n, b) => n + b.size, 0);
    const answered = (await toTab(tab.id, { type: MSG.ping })) !== undefined;
    if (viewerPlace(answered, bytes, MAX_IMAGES_BYTES) === 'panel') return false;
    const images = source.images && (await Promise.all(source.images.map(toDataUrl)));
    // One viewer at a time: a second click shows the new media in it.
    if (open.current?.tab !== tab.id) {
      close(false);
      const id = tab.id;
      const line = viewerLine(id, () => open.current?.line === line && close(true));
      open.current = { tab: id, line, square };
    }
    open.current.square = square;
    open.current.line.show({
      commentId: source.commentId,
      screenshot: source.screenshot,
      images,
      index,
    });
    return true;
  };

  return <PageViewerContext.Provider value={overPage}>{children}</PageViewerContext.Provider>;
}
