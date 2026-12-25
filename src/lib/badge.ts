// Pinpoint's icon on every tab (MAS-289 part 4, UC-153): the comment count while a session is in
// progress, a grayed icon where Pinpoint can't work. Set per tab, from the background, whenever the review or the tab's page changes.
import { i18n } from '#i18n';
import { commentCounts, listSessions } from './db';
import { badgeText, reviewState, suggestedName, type ReviewState } from './reviewState';
import { blockedByChrome, sitePattern } from './sites';
import undecided from '@/components/ui/theme/undecided.css?inline';

const ICON = { 16: '/icon/16.png', 32: '/icon/32.png' } as const;
/** A value of the theme's file, as text: the background has no stylesheet to read it from. */
const valueOf = (name: string) => undecided.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1]?.trim();
/** Dark gray while in progress (not in the design yet). */
const COLOR = valueOf('--pp-x-color-badge');
const TEXT = valueOf('--pp-x-color-badge-text');

/** The icon, grayed and faded: made once from the icon itself, no other image to keep. */
let grayIcon: Promise<Record<number, ImageData>> | undefined;
const gray = () =>
  (grayIcon ??= Promise.all(
    Object.entries(ICON).map(async ([size, path]) => {
      const n = Number(size);
      const blob = await (await fetch(browser.runtime.getURL(path))).blob();
      const ctx = new OffscreenCanvas(n, n).getContext('2d')!;
      ctx.drawImage(await createImageBitmap(blob), 0, 0, n, n);
      const image = ctx.getImageData(0, 0, n, n);
      const p = image.data;
      for (let i = 0; i < p.length; i += 4) {
        const l = 0.3 * p[i]! + 0.59 * p[i + 1]! + 0.11 * p[i + 2]!;
        p[i] = p[i + 1] = p[i + 2] = l;
        p[i + 3] = p[i + 3]! * 0.5;
      }
      return [n, image] as const;
    }),
  ).then(Object.fromEntries));

function title(state: ReviewState) {
  if (state.kind === 'active')
    return `${state.session.name || suggestedName(state.session, state.firstPage)}: ${i18n.t('common.comments', state.total)}`;
  return i18n.t('badge.idle');
}

async function showOn(tab: { id?: number; url?: string }, state: ReviewState) {
  const tabId = tab.id;
  if (!tabId) return;
  const blocked = blockedByChrome(tab.url) || !sitePattern(tab.url);
  const a = browser.action;
  await Promise.all([
    blocked
      ? gray().then((imageData) => a.setIcon({ tabId, imageData }))
      : a.setIcon({ tabId, path: ICON }),
    a.setTitle({ tabId, title: blocked ? i18n.t('badge.blocked') : title(state) }),
    a.setBadgeText({ tabId, text: blocked ? '' : badgeText(state) }),
    state.kind === 'active' && COLOR && a.setBadgeBackgroundColor({ tabId, color: COLOR }),
    TEXT && a.setBadgeTextColor({ tabId, color: TEXT }),
  ]);
}

const current = async () => reviewState(...(await Promise.all([listSessions(), commentCounts()])));

/**
 * One update after another: one reading the review earlier but ending later would leave an old
 * count on the icon.
 */
let queue = Promise.resolve();
const next = (update: () => Promise<unknown>) =>
  (queue = queue.then(update).then(
    () => {},
    () => {},
  ));

/** Every tab: the review changed. */
export const updateBadges = () =>
  next(async () => {
    const [state, tabs] = await Promise.all([current(), browser.tabs.query({})]);
    await Promise.all(tabs.map((t) => showOn(t, state).catch(() => {})));
  });

/** One tab: its page changed (Chrome also forgets a tab's own icon when it navigates). */
export const updateBadge = (tab: { id?: number; url?: string }) =>
  next(async () => showOn(tab, await current()));
