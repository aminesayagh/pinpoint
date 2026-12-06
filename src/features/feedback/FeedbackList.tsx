import { useEffect, useState } from 'react';
import type { CommentView } from '@/lib/db';
import { ago } from '@/lib/time';
import { titleOf } from './issue';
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

/** The page in the active tab, to know which rows can be shown on it. */
function useActivePage() {
  const [tab, setTab] = useState<{ id: number; page: string }>();
  useEffect(() => {
    const read = () =>
      void browser.tabs
        .query({ active: true, currentWindow: true })
        .then(([t]) => setTab(t?.id && t.url ? { id: t.id, page: pageKey(t.url) } : undefined));
    read();
    browser.tabs.onActivated.addListener(read);
    browser.tabs.onUpdated.addListener(read);
    return () => {
      browser.tabs.onActivated.removeListener(read);
      browser.tabs.onUpdated.removeListener(read);
    };
  }, []);
  return tab;
}

/**
 * The comments of the session on the active page whose element is gone (UC-26). Asked again when
 * the page or the comments change.
 */
function useGone(items: CommentView[], tab?: { id: number; page: string }) {
  const [gone, setGone] = useState<Set<string>>(new Set());
  useEffect(() => {
    const here = items.filter((c) => c.element && tab && pageOf(c) === tab.page);
    if (!tab || !here.length) return;
    browser.tabs
      .sendMessage(tab.id, {
        type: 'pinpoint:find',
        selectors: here.map((c) => c.element!.selector),
      })
      .then(
        (found: boolean[]) => setGone(new Set(here.filter((_, i) => !found[i]).map((c) => c.id))),
        () => setGone(new Set()), // Pinpoint isn't on this page: nothing to tell
      );
  }, [items, tab]);
  return gone;
}

/** The comments of a session (UC-26 to UC-30). Read only: a comment is changed from its pin. */
export function FeedbackList({
  items,
  titleTemplate,
}: {
  items: CommentView[];
  titleTemplate?: string;
}) {
  const [group, setGroup] = useState<GroupBy>('page');
  const [sort, setSort] = useState<SortBy>('position');
  const tab = useActivePage();
  const gone = useGone(items, tab);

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
                      title={titleOf(c, titleTemplate)}
                      detail={
                        group === 'page'
                          ? sizeLabel(c.metadata.viewport_width)
                          : shortPage(pageOf(c))
                      }
                      gone={!!here && gone.has(c.id)}
                      onReveal={
                        here && c.element && !gone.has(c.id)
                          ? () =>
                              void browser.tabs
                                .sendMessage(tab.id, {
                                  type: 'pinpoint:reveal',
                                  selector: c.element!.selector,
                                })
                                .catch(() => {})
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

/** A row on the active page scrolls to its element; a row on another page does nothing. */
function Row({
  comment: c,
  title,
  detail,
  gone,
  onReveal,
}: {
  comment: CommentView;
  title: string;
  detail: string;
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
          {detail} · {ago(c.created_at)}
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
      {(gone || c.status !== 'draft') && (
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
