import { CircleX } from 'lucide-react';
import { Button, Tooltip } from '@heroui/react';
import { useEffect, useState, type ReactNode } from 'react';
import {
  blockedByChrome,
  grantedSites,
  hasSiteAccess,
  injectContentScript,
  removeSiteAccess,
  requestSiteAccess,
  sitePattern,
} from '@/lib/sites';
import { useActiveTab } from '@/lib/useActiveTab';

/**
 * Whether Pinpoint may review the current tab's site, and asks for it (UC-03). The session's
 * actions get `allowed`. Once the site is allowed, nothing shows (MAS-230).
 */
export function SiteAccess({ children }: { children: (allowed: boolean) => ReactNode }) {
  const tab = useActiveTab();
  // Kept with the page it was checked for: a new page isn't allowed until checked.
  const [access, setAccess] = useState<{ url?: string; allowed: boolean }>();
  const allowed = access?.url === tab?.url ? access?.allowed : undefined;
  const [error, setError] = useState<string>();
  const site = sitePattern(tab?.url);

  useEffect(() => {
    let live = true;
    let latest = 0; // only the last check counts: an older answer may come back later
    const check = () => {
      const n = ++latest;
      void hasSiteAccess(tab?.url).then(
        (a) => live && n === latest && setAccess({ url: tab?.url, allowed: a }),
      );
    };
    check();
    browser.permissions.onAdded.addListener(check);
    browser.permissions.onRemoved.addListener(check);
    browser.storage.local.onChanged.addListener(check);
    return () => {
      live = false;
      browser.permissions.onAdded.removeListener(check);
      browser.permissions.onRemoved.removeListener(check);
      browser.storage.local.onChanged.removeListener(check);
    };
  }, [tab?.url]);

  async function allow() {
    setError(undefined);
    try {
      if ((await requestSiteAccess(tab?.url)) && tab?.id) await injectContentScript(tab.id);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const host = site?.replace(/^https?:\/\//, '').replace(/\/\*$/, '');
  const usable = !!site && !!allowed && !blockedByChrome(tab?.url);
  const message = blockedByChrome(tab?.url) || !site || allowed === false || error;
  return (
    <>
      {message && (
        <section className="flex flex-col gap-3 rounded-lg border border-default p-3">
          {/* Only while there is something to do: once a site is allowed, nothing is said
              about it again (removing it is in Settings › Manage account). */}
          {blockedByChrome(tab?.url) ? (
            <p className="text-sm text-muted">
              Chrome doesn't let extensions work on this page. Open the site you're reviewing.
            </p>
          ) : !site ? (
            <p className="text-sm text-muted">Open a website (http or https) to review it.</p>
          ) : (
            allowed === false && (
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm">
                  Allow <strong>{host}</strong> to review it in this tab.
                </p>
                <Button size="sm" onPress={() => void allow()}>
                  Allow
                </Button>
              </div>
            )
          )}
          {error && <p className="text-sm text-danger">{error}</p>}
        </section>
      )}
      {children(usable)}
    </>
  );
}

/** Settings › Manage account: the sites Pinpoint may review, each with its access to remove. */
export function AllowedSites() {
  const [sites, setSites] = useState<string[]>();
  useEffect(() => {
    const load = () => void grantedSites().then(setSites);
    load();
    browser.storage.local.onChanged.addListener(load);
    browser.permissions.onRemoved.addListener(load);
    return () => {
      browser.storage.local.onChanged.removeListener(load);
      browser.permissions.onRemoved.removeListener(load);
    };
  }, []);
  if (!sites) return null;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-semibold">Allowed sites</h2>
      {sites.length === 0 ? (
        <p className="text-sm text-muted">None yet. Pinpoint asks on a site the first time.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {sites.map((site) => {
            const host = site.replace(/^https?:\/\//, '').replace(/\/\*$/, '');
            return (
              <li key={site} className="flex items-center justify-between gap-2 text-sm">
                {host}
                <Tooltip delay={300}>
                  <Button
                    isIconOnly
                    size="sm"
                    variant="ghost"
                    aria-label={`Remove access to ${host}`}
                    onPress={() => void removeSiteAccess(site)}
                  >
                    <CircleX size={16} />
                  </Button>
                  <Tooltip.Content>Remove access to {host}</Tooltip.Content>
                </Tooltip>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
