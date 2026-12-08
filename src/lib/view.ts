// The tab's screen size and color scheme (MAS-237, MAS-238), through Chrome's debugger: the
// background only. While attached, Chrome shows its yellow "debugging this browser" bar; it
// detaches once the tab is back to how it is. Cancelling that bar detaches too: the tab is then
// shown as it is again.
import { SCREENS, VIEWS_KEY, type View } from './messages';

const target = (tabId: number) => ({ tabId });
const send = (tabId: number, method: string, params?: object) =>
  browser.debugger.sendCommand(target(tabId), method, params);

async function views(): Promise<Record<string, View>> {
  return ((await browser.storage.session.get(VIEWS_KEY))[VIEWS_KEY] as Record<string, View>) ?? {};
}
async function save(tabId: number, view?: View) {
  const all = await views();
  if (view && (view.screen || view.scheme)) all[tabId] = view;
  else delete all[tabId];
  await browser.storage.session.set({ [VIEWS_KEY]: all });
}

export async function setView(tabId: number, view: View) {
  if (!view.screen && !view.scheme) {
    await browser.debugger.detach(target(tabId)).catch(() => {});
    return save(tabId);
  }
  await browser.debugger.attach(target(tabId), '1.3').catch((e: Error) => {
    if (!/already attached/i.test(e.message)) throw e;
  });
  if (view.screen) {
    await send(tabId, 'Emulation.setDeviceMetricsOverride', {
      ...SCREENS[view.screen],
      mobile: true,
    });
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
 * An emulated tab's screenshot, at its emulated size: the tab's own screenshot would show the
 * whole window, and the crop would land in the wrong place. Nothing for a tab shown as it is.
 */
export async function viewShot(tabId: number) {
  if (!(await views())[tabId]?.screen) return;
  const { data } = (await send(tabId, 'Page.captureScreenshot', { format: 'png' })) as {
    data: string;
  };
  return `data:image/png;base64,${data}`;
}

/** The yellow bar cancelled, or the tab closed: the tab is shown as it is. */
export function watchViews() {
  browser.debugger.onDetach.addListener((source) => {
    if (source.tabId) void save(source.tabId);
  });
  browser.tabs.onRemoved.addListener((tabId) => void save(tabId));
}
