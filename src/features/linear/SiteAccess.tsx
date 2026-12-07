import { CircleX } from 'lucide-react';
import { Button, Tooltip } from '@heroui/react';
import { useEffect, useState, type ReactNode } from 'react';
import {
  blockedByChrome,
  hasSiteAccess,
  injectContentScript,
  removeSiteAccess,
  requestSiteAccess,
  sitePattern,
} from '@/lib/sites';
import { useActiveTab } from '@/lib/useActiveTab';

/**
 * Shows whether Pinpoint may review the current tab's site, and asks for it. In a session it is
 * the first card (UC-03): the site, then the session's actions, which get `allowed`.
 */
export function SiteAccess({ children }: { children?: (allowed: boolean) => ReactNode }) {
  const inSession = !!children;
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
  return (
    <section
      className={
        inSession
          ? 'flex flex-col gap-3 rounded-lg border border-default p-3'
          : 'flex flex-col gap-2'
      }
    >
      {!inSession && <h2 className="text-sm font-semibold">This site</h2>}
      {blockedByChrome(tab?.url) ? (
        <p className="text-sm text-muted">
          Chrome doesn't let extensions work on this page. Open the site you're reviewing.
        </p>
      ) : !site ? (
        <p className="text-sm text-muted">Open a website (http or https) to review it.</p>
      ) : (
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm">
            {inSession ? (
              allowed ? (
                <>
                  Reviewing <strong>{host}</strong> in this tab.
                </>
              ) : (
                <>
                  Allow <strong>{host}</strong> to review it in this tab.
                </>
              )
            ) : (
              <>
                <strong>{host}</strong>: {allowed ? 'Pinpoint can review it' : 'not allowed yet'}
              </>
            )}
          </p>
          {allowed ? (
            <Tooltip delay={300}>
              <Button
                isIconOnly
                size="sm"
                variant="ghost"
                aria-label={`Remove access to ${host}`}
                onPress={() => void removeSiteAccess(tab?.url)}
              >
                <CircleX size={16} />
              </Button>
              <Tooltip.Content>Remove access to {host}</Tooltip.Content>
            </Tooltip>
          ) : (
            <Button size="sm" onPress={() => void allow()}>
              Allow
            </Button>
          )}
        </div>
      )}
      {error && <p className="text-sm text-danger">{error}</p>}
      {children?.(!!site && !!allowed && !blockedByChrome(tab?.url))}
    </section>
  );
}
