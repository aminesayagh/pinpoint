import { FileDown } from 'lucide-react';
import { Button } from '@heroui/react';
import { useState } from 'react';
import { Hint } from '@/components/IconButton';
import { listCommentMedia, type CommentView, type SessionView } from '@/lib/db';
import { download } from '@/lib/download';
import { plural } from '@/lib/reviewState';
import { destinationNames } from '@/features/linear/destinationNames';
import { useConfiguration } from '@/features/linear/useConfiguration';
import { exportComments } from './exportComments';

/** The file's name: the review's, then the day, as "pinpoint-checkout-review-2026-12-15.zip". */
const fileName = (s: SessionView) => {
  const name = (s.parent?.title ?? s.name ?? 'review')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  return `pinpoint-${name || 'review'}-${new Date().toISOString().slice(0, 10)}.zip`;
};

/**
 * MAS-301: the checked comments downloaded as a zip (a CSV and their media), beside Send. Nothing
 * changes after it: drafts stay drafts, to send or export again.
 */
export function ExportButton({
  session,
  comments,
  onError,
}: {
  session: SessionView;
  comments: CommentView[];
  onError: (message?: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const template = useConfiguration(session.configuration_id)?.titleTemplate;
  const label = `Export ${plural(comments.length, 'comment')} as CSV`;
  async function run() {
    setBusy(true);
    onError(undefined);
    try {
      const names = await destinationNames(session.configuration_id);
      const zip = await exportComments(session, comments, names, listCommentMedia, template);
      download(new Blob([zip], { type: 'application/zip' }), fileName(session));
    } catch (e) {
      onError(`Could not export: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Hint label={label}>
      <Button
        isIconOnly
        aria-label={label}
        isDisabled={!comments.length || busy}
        onPress={() => void run()}
      >
        <FileDown size={16} />
      </Button>
    </Hint>
  );
}
