// Site access. Chrome only allows screenshots with access to all websites (or a fresh toolbar
// click), so Pinpoint asks Chrome once for all sites, and keeps its own list of the sites the
// reviewer allowed: the selection script only ever loads on those. Localhost works like any site.

import { toTab } from './messages.ts'; // with .ts: the tests load this file in plain Node

const ALL_SITES = '<all_urls>';
import { MSG } from './messageNames.ts';

/** Match pattern for the site of a URL, any port: `http://localhost/*`. Undefined for chrome:// etc. */
export function sitePattern(url: string | undefined) {
  if (!url) return undefined;
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? `${u.protocol}//${u.hostname}/*` : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Pages where Chrome lets no extension run: its own pages and the Web Store (UC-03). They get
 * their own message, since allowing the site can't help there.
 */
export function blockedByChrome(url: string | undefined) {
  if (!url) return false;
  return (
    /^(chrome|chrome-extension|chrome-untrusted|chrome-search|edge|about|view-source|devtools):/.test(
      url,
    ) || /^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)([/?#]|$)/.test(url)
  );
}

// Loaded when needed: WXT's storage reaches for the extension as it loads, and this file's pure
// helpers (sitePattern, blockedByChrome) are tested outside of it.
const sites = async () => (await import('./store.ts')).allowedSites;
const allowedList = async () => (await sites()).getValue();
const removed = async () => (await import('./store.ts')).removedSites;

/** Sites Pinpoint may review now: the reviewer's list, if Chrome still grants all sites. */
export async function grantedSites(): Promise<string[]> {
  return (await browser.permissions.contains({ origins: [ALL_SITES] })) ? allowedList() : [];
}

export async function hasSiteAccess(url: string | undefined) {
  const site = sitePattern(url);
  return !!site && (await grantedSites()).includes(site);
}

/** Must run inside a click handler: Chrome only shows its prompt for a user gesture. */
export async function requestSiteAccess(url: string | undefined) {
  const site = sitePattern(url);
  if (!site) return false;
  // Ask Chrome first, before any await that could lose the click's user activation.
  if (!(await browser.permissions.request({ origins: [ALL_SITES] }))) return false;
  await addSite(site);
  return true;
}

/** On the list, and no longer among the sites the reviewer removed: they asked for it again. */
async function addSite(site: string) {
  const list = await allowedList();
  if (!list.includes(site)) await (await sites()).setValue([...list, site]);
  const gone = await (await removed()).getValue();
  if (gone.includes(site)) await (await removed()).setValue(gone.filter((s) => s !== site));
}

/**
 * Adds the site to Pinpoint's list without a prompt, when Chrome already grants all sites: opening
 * the popup allows the site (MAS-289). False when Chrome would have to ask (a click must, then).
 */
export async function allowIfGranted(url: string | undefined) {
  const site = sitePattern(url);
  if (!site || !(await browser.permissions.contains({ origins: [ALL_SITES] }))) return false;
  // Removed by the reviewer in Settings: only their own click allows it again.
  if ((await (await removed()).getValue()).includes(site)) return false;
  const list = await allowedList();
  if (!list.includes(site)) await (await sites()).setValue([...list, site]);
  return true;
}

/** The background's side of Start session (pendingStart): Chrome granted all sites meanwhile. */
export async function allowGranted(url: string | undefined) {
  const site = sitePattern(url);
  if (!site || !(await browser.permissions.contains({ origins: [ALL_SITES] }))) return false;
  await addSite(site);
  return true;
}

/** Takes the site off Pinpoint's list. Chrome's all-sites grant stays for the other sites. */
export async function removeSiteAccess(url: string | undefined) {
  const site = sitePattern(url);
  if (!site) return false;
  const list = await allowedList();
  await (await sites()).setValue(list.filter((s) => s !== site));
  const gone = await (await removed()).getValue();
  if (!gone.includes(site)) await (await removed()).setValue([...gone, site]);
  return true;
}

export const CONTENT_SCRIPT = 'content-scripts/content.js';
/** In the page's own world, from the start of each load: its console (UC-50). */
const CONSOLE_SCRIPT = 'console.js';
const IDS = ['pinpoint', 'pinpoint-console'];

/** Registers the content scripts on every allowed site so they load after each navigation. */
export async function syncContentScript() {
  const matches = await grantedSites();
  const existing = await browser.scripting.getRegisteredContentScripts({ ids: IDS });
  if (existing.length)
    await browser.scripting.unregisterContentScripts({ ids: existing.map((s) => s.id) });
  if (matches.length) {
    await browser.scripting.registerContentScripts([
      { id: 'pinpoint', js: [CONTENT_SCRIPT], matches, runAt: 'document_idle' },
      {
        id: 'pinpoint-console',
        js: [CONSOLE_SCRIPT],
        matches,
        runAt: 'document_start',
        world: 'MAIN',
      },
    ]);
  }
}

/** Injects the content script into an already open tab (registration only covers new loads). */
export async function injectContentScript(tabId: number) {
  // The console from now on; what the page printed before this stays out.
  await browser.scripting
    .executeScript({ target: { tabId }, files: [`/${CONSOLE_SCRIPT}`], world: 'MAIN' })
    .catch(() => {});
  await browser.scripting.executeScript({
    target: { tabId },
    files: ['/content-scripts/content.js'],
  });
}

/**
 * Makes sure Pinpoint can talk to the page in this tab: asks for the site if needed (only works
 * from a click), then injects the content script if it is not loaded yet. False if refused.
 */
export async function reachPage(tab: { id?: number; url?: string }) {
  if (!tab.id || !sitePattern(tab.url)) return false;
  if (!(await hasSiteAccess(tab.url)) && !(await requestSiteAccess(tab.url))) return false;
  // The page script answers every message: no answer, it isn't there yet.
  if ((await toTab(tab.id, { type: MSG.ping })) !== true) await injectContentScript(tab.id);
  return true;
}
