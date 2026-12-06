import { Button, Label, TextArea, TextField } from '@heroui/react';
import { useState } from 'react';
import { deleteComment, updateComment, type CommentView } from '@/lib/db';
import { isLocked, titleOf } from './issue';
import { groupComments, shortPage, sizeLabel } from './organize';
import { SavedThumbnail } from './Thumbnail';

type Order = 'page' | 'time';

/** The comments of a session, by page and window size (default) or in the order they were made. */
export function FeedbackList({
  items,
  titleTemplate,
}: {
  items: CommentView[];
  titleTemplate?: string;
}) {
  const [order, setOrder] = useState<Order>('page');
  const toggle = (value: Order, label: string) => (
    <button
      type="button"
      aria-pressed={order === value}
      className={order === value ? 'font-semibold' : 'text-muted'}
      onClick={() => setOrder(value)}
    >
      {label}
    </button>
  );

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center gap-3 text-sm">
        <h2 className="mr-auto font-semibold">Comments ({items.length})</h2>
        {items.length > 1 && (
          <>
            {toggle('page', 'By page')}
            {toggle('time', 'By time')}
          </>
        )}
      </div>
      {!items.length && <p className="text-sm text-muted">No comments yet.</p>}
      {order === 'time' ? (
        <Items items={items} template={titleTemplate} />
      ) : (
        groupComments(items).map((g) => (
          <div key={g.key} className="flex flex-col gap-2">
            <h3 className="truncate text-xs text-muted" title={g.page}>
              {shortPage(g.page)} · {sizeLabel(g.items[0]!.metadata.viewport_width)} {g.viewport}
            </h3>
            <Items items={g.items} template={titleTemplate} />
          </div>
        ))
      )}
    </section>
  );
}

function Items({ items, template }: { items: CommentView[]; template?: string }) {
  const [editing, setEditing] = useState<string>();
  return (
    <ul className="flex flex-col gap-2 text-sm">
      {items.map((i) =>
        editing === i.id ? (
          <li key={i.id}>
            <Editor item={i} onDone={() => setEditing(undefined)} />
          </li>
        ) : (
          <li key={i.id} className="flex items-start gap-3">
            <SavedThumbnail commentId={i.id} alt={`Screenshot of comment #${i.sequence_number}`} />
            <span className="min-w-0">
              {isLocked(i) ? (
                <>
                  #{i.sequence_number} {titleOf(i, template)}
                </>
              ) : (
                <button
                  type="button"
                  className="text-left hover:underline"
                  aria-label={`Edit #${i.sequence_number} ${titleOf(i, template)}`}
                  onClick={() => setEditing(i.id)}
                >
                  #{i.sequence_number} {titleOf(i, template)}
                </button>
              )}
              {i.status === 'unconfirmed' && (
                <span className="block text-xs text-warning">
                  Not confirmed: the issue may exist in Linear.
                </span>
              )}
              {i.issue?.url && (
                <>
                  {' · '}
                  <a className="underline" href={i.issue.url} target="_blank" rel="noreferrer">
                    {i.issue.external_id}
                  </a>
                </>
              )}
            </span>
          </li>
        ),
      )}
    </ul>
  );
}

/** Edit a draft's text, or delete it. Saved on Done. */
function Editor({ item, onDone }: { item: CommentView; onDone: () => void }) {
  const [text, setText] = useState(item.content.text);
  const [error, setError] = useState<string>();
  const run = (action: () => Promise<unknown>) =>
    void action().then(onDone, (e: Error) => setError(`Could not save: ${e.message}`));

  return (
    <form
      className="flex flex-col gap-2 rounded-lg border border-default p-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => updateComment(item.id, { content: { text: text.trim() } }));
      }}
    >
      <SavedThumbnail commentId={item.id} alt={`Screenshot of comment #${item.sequence_number}`} />
      <TextField value={text} onChange={setText} autoFocus>
        <Label>Comment</Label>
        <TextArea rows={4} />
      </TextField>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" isDisabled={!text.trim()}>
          Done
        </Button>
        <Button size="sm" variant="secondary" onPress={onDone}>
          Cancel
        </Button>
        <Button
          size="sm"
          variant="danger-soft"
          className="ml-auto"
          onPress={() =>
            confirm(`Delete comment #${item.sequence_number}? It cannot be undone.`) &&
            run(() => deleteComment(item.id))
          }
        >
          Delete
        </Button>
      </div>
    </form>
  );
}
