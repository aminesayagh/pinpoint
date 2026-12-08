// The tab's screen size and color scheme (MAS-237, MAS-238), through Chrome's debugger: the
// background only. While attached, Chrome shows its yellow "debugging this browser" bar; it
// detaches once the tab is back to how it is. Cancelling that bar detaches too: the tab is then
// shown as it is again.
import { SCREENS, VIEW_LOST_KEY, VIEWS_KEY, type View } from './messages';

const target = (tabId: number) => ({ tabId });
const send = (tabId: number, method: string, params?: object) =>
  browser.debugger.sendCommand(target(tabId), method, params);

async function views(): Promise<Record<string, View>> {
  return ((await browser.storage.session.get(VIEWS_KEY))[VIEWS_KEY] as Record<string, View>) ?? {};
}
// One save at a time: two at once (a tab closing while another changes) would each write back
// the record they read, and one change would be lost.
let saving: Promise<unknown> = Promise.resolve();
function save(tabId: number, view?: View) {
  const next = saving.then(async () => {
    const all = await views();
    if (!view && !(tabId in all)) return;
    if (view && (view.screen || view.scheme)) all[tabId] = view;
    else delete all[tabId];
    await browser.storage.session.set({ [VIEWS_KEY]: all });
  });
  saving = next.catch(() => {});
  return next;
}

async function lost(tabId: number, why?: string) {
  const all =
    ((await browser.storage.session.get(VIEW_LOST_KEY))[VIEW_LOST_KEY] as Record<string, string>) ??
    {};
  if (why) all[tabId] = why;
  else if (tabId in all) delete all[tabId];
  else return;
  await browser.storage.session.set({ [VIEW_LOST_KEY]: all });
}

export async function setView(tabId: number, view: View) {
  await lost(tabId); // a new choice: the last loss is old news
  if (!view.screen && !view.scheme) {
    await browser.debugger.detach(target(tabId)).catch(() => {});
    return save(tabId);
  }
  // Chrome gives the same error whoever is attached. Attached already by Pinpoint (the tab has a
  // view saved, cleared on detach): go on. By another tool: say so, Pinpoint can't emulate then.
  const ours = tabId in (await views());
  await browser.debugger.attach(target(tabId), '1.3').catch((e: Error) => {
    if (!ours || !/already attached/i.test(e.message)) throw e;
  });
  if (view.screen) {
    const size = SCREENS[view.screen];
    // A tablet is taller than most laptop windows: the page is shrunk to fit the tab, or its
    // bottom (and the toolkit there) would be cut off.
    const tab = await browser.tabs.get(tabId);
    const scale = Math.min(
      1,
      (tab.width ?? size.width) / size.width,
      (tab.height ?? size.height) / size.height,
    );
    await send(tabId, 'Emulation.setDeviceMetricsOverride', { ...size, mobile: true, scale });
    view = { ...view, scale };
    await send(tabId, 'Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  } else {
    await send(tabId, 'Emulation.clearDeviceMetricsOverride');
    await send(tabId, 'Emulation.setTouchEmulationEnabled', { enabled: false });
  }
  await send(tabId, 'Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: view.scheme ?? '' }],
  });
  await save(tabId, view);
}

/**
 * An emulated tab's screenshot, at its emulated size: the tab's own screenshot shows the whole
 * window, and the crop would land in the wrong place. Not the debugger's screenshot: Chrome draws
 * the shrunk page at full size to take it, and the page flashes. The visible tab instead, cut to
 * the emulated page, which Chrome draws shrunk at its top left. Nothing for a tab shown as it is.
 */
export async function viewShot(tabId: number) {
  const view = (await views())[tabId];
  if (!view?.screen) return;
  const tab = await browser.tabs.get(tabId);
  const shot = await browser.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
  const bitmap = await createImageBitmap(await (await fetch(shot)).blob());
  const pixels = bitmap.width / (tab.width || bitmap.width); // device pixels per CSS pixel
  const size = SCREENS[view.screen];
  const scale = (view.scale ?? 1) * pixels;
  const width = Math.min(bitmap.width, Math.round(size.width * scale));
  const height = Math.min(bitmap.height, Math.round(size.height * scale));
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, width, height, 0, 0, width, height);
  const bytes = new Uint8Array(
    await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer(),
  );
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:image/png;base64,${btoa(binary)}`;
}

/** No session in progress any more: every tab is shown as it is, the toolkit being gone. */
export async function clearViews() {
  for (const id of Object.keys(await views())) await setView(Number(id), {}).catch(() => {});
}

/**
 * The yellow bar cancelled, or the tab closed: the tab is shown as it is. Chrome detaching on its
 * own (DevTools opened, or something on the page): the view is put back once, or the reason is
 * kept for the toolkit to show, rather than the page silently going back to laptop size.
 */
const retried = new Map<number, number>(); // tab id → when its view was last put back
export function watchViews() {
  browser.debugger.onDetach.addListener((source, reason) => {
    const tabId = source.tabId;
    if (!tabId) return;
    void (async () => {
      const view = (await views())[tabId];
      const again = Date.now() - (retried.get(tabId) ?? 0) > 5000; // never a detach loop
      if (view && reason !== 'canceled_by_user' && again) {
        retried.set(tabId, Date.now());
        const alive = await browser.tabs.get(tabId).then(
          () => true,
          () => false,
        );
        if (alive)
          try {
            return await setView(tabId, view);
          } catch (e) {
            await lost(tabId, `Chrome left the ${view.screen ?? view.scheme} view: ${String(e)}`);
          }
        else retried.delete(tabId);
      } else if (view && reason !== 'canceled_by_user') {
        await lost(tabId, `Chrome left the ${view.screen ?? view.scheme} view (${reason}).`);
      }
      await save(tabId);
    })().catch(() => {});
  });
  browser.tabs.onRemoved.addListener((tabId) => void save(tabId));
}
