// Runs an agent on the page of a tab (background, UC-195): the page read and photographed, the
// backend asked, and each problem written as a draft comment (UC-196). The chat reads the tables.
import { i18n } from '#i18n';
import {
  addAiAnswer,
  addChatMessage,
  addComment,
  AI_ANSWER_STATUS,
  getSession,
  listTexts,
  SCREEN,
  SESSION_STATUS,
  setAiAnswer,
  type Agent,
} from '@/lib/db';
import { LANG } from '@/lib/locale';
import { toTab, type PageContext, type ScreenRead } from '@/lib/messages';
import { MSG } from '@/lib/messageNames';
import { hasSiteAccess } from '@/lib/sites';
import { views } from '@/lib/store';
import { cropScreenshot } from '@/features/selection/crop';
import { check } from './backend';
import { pagePicture, toBase64, withAround } from './picture';

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Why it can't start, to show the reviewer; nothing once it is started: the answer says the rest. */
export async function runAgent(
  sessionId: string,
  tabId: number,
  agent: Agent,
): Promise<string | undefined> {
  const tab = await browser.tabs.get(tabId);
  const session = await getSession(sessionId);
  if (!session) return i18n.t('errors.sessionGone');
  if (session.status === SESSION_STATUS.ended) return i18n.t('errors.sessionEnded');
  if (!tab.url || !(await hasSiteAccess(tab.url))) return i18n.t('popup.allowFirst');

  const size = (await views.getValue())[tabId]?.screen;
  const message = await addChatMessage({
    session_id: sessionId,
    page_url: tab.url,
    screen: SCREEN[size ?? 'laptop'],
  });
  const answer = await addAiAnswer({ chat_message_id: message.id, agent });
  // Not waited for: the panel only needs to know that it started.
  void work().then(
    () => setAiAnswer(answer.id, { status: AI_ANSWER_STATUS.answered }),
    (e: Error) => {
      console.warn('Pinpoint: the agent could not answer.', e.message);
      return setAiAnswer(answer.id, { status: AI_ANSWER_STATUS.failed });
    },
  );
  return;

  async function work() {
    const read = answer.id;
    const page = await toTab<ScreenRead>(tabId, { type: MSG.readScreen, read, agent });
    if (!page) throw new Error('the page could not be read');
    let shot: string;
    try {
      shot = await shoot();
    } finally {
      void toTab(tabId, { type: MSG.pictureTaken, read });
    }
    const { width, height, title, parts } = page.screen;
    const picture = await pagePicture(shot, { width, height }, size && tab.width);
    const problems = await check(
      agent,
      {
        title,
        parts: parts.map(({ id, tag, text, box }) => ({ id, tag, text, box })),
        measured: page.measured,
        known: await listTexts(sessionId, page.page_url),
        language: LANG,
      },
      { data: await toBase64(picture.sent), mimeType: picture.sent.type, width, height },
    );
    const places =
      (await toTab<(PageContext | null)[]>(tabId, {
        type: MSG.describeParts,
        read,
        parts: problems.map((p) => p.part),
      })) ?? [];
    for (const [i, p] of problems.entries()) {
      const place = places[i];
      const [x, y, w, h] = parts[p.part - 1]!.box;
      const around = withAround({ x, y, width: w, height: h }, { width, height });
      const part = await cropScreenshot(picture.page, around, width).catch(() => undefined);
      const { text, why_it_matters, developer_text } = p;
      if (i) await pause(2); // listed by the time they were written: never the same one
      await addComment(
        {
          session_id: sessionId,
          ai_answer_id: answer.id,
          content: { text, why_it_matters, developer_text },
          // Left the page meanwhile: the comment stays, with no pin.
          element: place?.page_url === page.page_url ? place.element : undefined,
          page_url: page.page_url,
          page_title: title || undefined,
          metadata: { viewport_width: width, viewport_height: height, screen: size },
        },
        part?.image_blob,
        picture.page,
      );
    }
  }

  /** Chrome only captures the tab shown in the window: checked before and after. */
  async function shoot() {
    const shown = async () =>
      (await browser.tabs.query({ active: true, windowId: tab.windowId }))[0]?.id === tabId;
    const left = new Error('another tab was opened');
    if (!(await shown())) throw left;
    const shot = await browser.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
    if (!(await shown())) throw left;
    return shot;
  }
}
