import { useEffect, useState } from 'react';
import { getUser, type CommentView } from '@/lib/db';
import { useLive } from '@/lib/useLive';
import { ago } from '@/lib/time';
import {
  groupComments,
  pageKey,
  pageOf,
  shortPage,
  sizeLabel,
  type GroupBy,
  type SortBy,
} from './organize';
import { SavedThumbnail } from './Thumbnail';

type Tab = { id: number; page: string };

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
  useEffect(() => {
    if (!tab) return;
    const here = items.filter((c) => c.element && pageOf(c) === tab.page);
    let live = true;
    const author = user && { name: user.name, avatar_url: user.avatar_url };
    const pins = here.map((c) => ({
      id: c.id,
      n: c.sequence_number,
      selector: c.element!.selector,
      text: c.content.text.split('\n')[0],
      created_at: c.created_at,
      author,
    }));
    const check = () =>
      browser.tabs.sendMessage(tab.id, { type: 'pinpoint:pins', pins }).then(
        ({ found, width }: { found: boolean[]; width: number }) => {
          const ids = here
            .filter(
              (c, i) => !found[i] && sizeLabel(c.metadata.viewport_width) === sizeLabel(width),
            )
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
  }, [items, tab, asked, user]);
  // The pins go only when the list closes or the tab changes. Clearing them on each change of
  // the comments closed the open card (a reply sent from it, for one).
  useEffect(() => {
    if (!tab) return;
    return () =>
      void browser.tabs.sendMessage(tab.id, { type: 'pinpoint:pins', pins: [] }).catch(() => {});
  }, [tab]);
  const gone = answer && answer.tab === tab ? answer.ids : new Set<string>();
  return { gone, recheck: () => ask((n) => n + 1) };
}

/** The comments of a session (UC-26 to UC-30). Read only: a comment is changed from its pin. */
export function FeedbackList({ items }: { items: CommentView[] }) {
  const [group, setGroup] = useState<GroupBy>('page');
  const [sort, setSort] = useState<SortBy>('position');
  const tab = useActivePage();
  const { gone, recheck } = usePins(items, tab);

  return (
    <section className="flex flex-col gap-3 text-sm">
      <h2 className="font-semibold">Comments ({items.length})</h2>
      {!items.length ? (
        <p className="text-muted">No comments yet.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Choice
              label="Group"
              value={group}
              onChange={setGroup}
              options={{ page: 'Page', size: 'Screen size' }}
            />
            <Choice
              label="Sort"
              value={sort}
              onChange={setSort}
              options={{ position: 'Position', order: 'Order' }}
            />
          </div>
          {groupComments(items, group, sort).map((g) => (
            <div key={g.key} className="flex flex-col gap-2">
              <h3 className="truncate text-xs text-muted" title={g.key}>
                {g.label} · {g.items.length}
              </h3>
              <ul className="flex flex-col gap-2">
                {g.items.map((c) => {
                  const here = tab && pageOf(c) === tab.page;
                  return (
                    <Row
                      key={c.id}
                      comment={c}
                      // The reviewer's own words first; the issue title is for Linear.
                      title={c.content.text.split('\n')[0] ?? ''}
                      // Grouped by page, the group says it; by size, the page tells them apart.
                      detail={group === 'page' ? undefined : shortPage(pageOf(c))}
                      gone={!!here && gone.has(c.id)}
                      onReveal={
                        here && c.element && !gone.has(c.id)
                          ? () =>
                              void browser.tabs
                                .sendMessage(tab.id, {
                                  type: 'pinpoint:reveal',
                                  id: c.id,
                                })
                                .then((found: boolean) => found || recheck(), recheck)
                          : undefined
                      }
                    />
                  );
                })}
              </ul>
            </div>
          ))}
        </>
      )}
    </section>
  );
}

function Choice<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: Record<T, string>;
}) {
  return (
    <label className="flex flex-col gap-1 text-xs text-muted">
      {label}
      <select
        className="rounded-lg border border-default bg-surface px-2 py-1.5 text-sm text-foreground"
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
      >
        {(Object.entries(options) as [T, string][]).map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

/** A row on the active page scrolls to its pin and opens it; a row on another page does nothing. */
function Row({
  comment: c,
  title,
  detail,
  gone,
  onReveal,
}: {
  comment: CommentView;
  title: string;
  detail?: string;
  gone: boolean;
  onReveal?: () => void;
}) {
  const body = (
    <>
      <SavedThumbnail commentId={c.id} alt={`Screenshot of comment ${c.sequence_number}`} />
      <span className="min-w-0 flex-1">
        <span className="block truncate">
          {c.sequence_number} · {title}
        </span>
        <span className="block truncate text-xs text-muted">
          {detail && `${detail} · `}
          {ago(c.created_at)}
        </span>
      </span>
    </>
  );
  return (
    <li className="flex flex-col gap-1 rounded-lg border border-default p-2">
      {onReveal ? (
        <button
          type="button"
          className="flex items-center gap-3 text-left"
          aria-label={`Show comment ${c.sequence_number} on the page: ${title}`}
          onClick={onReveal}
        >
          {body}
        </button>
      ) : (
        <div className="flex items-center gap-3">{body}</div>
      )}
      {(gone || c.status === 'unconfirmed' || c.issue?.url) && (
        <span className="flex flex-wrap gap-2 pl-13 text-xs">
          {gone && <Tag>Not on the page anymore</Tag>}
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
    </li>
  );
}

const Tag = ({ children, warning }: { children: string; warning?: boolean }) => (
  <span className={`rounded bg-default/40 px-1.5 py-0.5 ${warning ? 'text-warning' : ''}`}>
    {children}
  </span>
);
