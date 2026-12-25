// The media of a comment as one series, in the order of its strip (design: Comment card, Media
// viewer): its screenshot first, then its images, then its video, last. A recorded comment's
// screenshot is its video's picture, not shown on its own.

export type Item<B> = { kind: 'image'; file: B } | { kind: 'video'; file: B; poster?: B };

export function seriesOf<B>({ shot, images, video }: { shot?: B; images: B[]; video?: B }) {
  const items: Item<B>[] = [...(shot && !video ? [shot] : []), ...images].map((file) => ({
    kind: 'image' as const,
    file,
  }));
  if (video) items.push({ kind: 'video', file: video, poster: shot });
  return items;
}

/**
 * Where a media clicked in the side panel opens: over the reviewed page when Pinpoint is on it and
 * the images not saved yet fit in one message to it (Chrome's limit), or else in the panel.
 */
export const viewerPlace = (pageAnswered: boolean, unsavedBytes: number, limit: number) =>
  pageAnswered && unsavedBytes <= limit ? 'page' : 'panel';
