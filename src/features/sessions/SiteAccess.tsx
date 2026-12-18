import { i18n } from '#i18n';
import { allowedSites } from '@/lib/store';
import { CircleX } from 'lucide-react';
import { IconButton } from '@/components/IconButton';
import { Match, Show, Switch } from '@/components/Show';
import { Button, Card } from '@/components/ui';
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
    const unwatch = allowedSites.watch(check);
    return () => {
      live = false;
      browser.permissions.onAdded.removeListener(check);
      browser.permissions.onRemoved.removeListener(check);
      unwatch();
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
      <Show when={message}>
        <Card className="rounded-lg p-3">
          {/* Only while there is something to do: once a site is allowed, nothing is said
              about it again (removing it is in Settings › Manage account). */}
          <Switch>
            <Match when={blockedByChrome(tab?.url)}>
              <p className="text-sm text-muted">{i18n.t('access.chromePage')}</p>
            </Match>
            <Match when={!site}>
              <p className="text-sm text-muted">{i18n.t('access.openWebsite')}</p>
            </Match>
            <Match when={allowed === false}>
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm">
                  {i18n.t('access.allowBefore')} <strong>{host}</strong>{' '}
                  {i18n.t('access.allowAfter')}
                </p>
                <Button size="sm" onPress={() => void allow()}>
                  {i18n.t('access.allow')}
                </Button>
              </div>
            </Match>
          </Switch>
          <Show when={error} as="p" className="text-sm text-danger">
            {error}
          </Show>
        </Card>
      </Show>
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
    const unwatch = allowedSites.watch(load);
    browser.permissions.onRemoved.addListener(load);
    return () => {
      unwatch();
      browser.permissions.onRemoved.removeListener(load);
    };
  }, []);
  if (!sites) return null;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-semibold">{i18n.t('access.sites')}</h2>
      <Show
        when={sites.length > 0}
        fallback={<p className="text-sm text-muted">{i18n.t('access.none')}</p>}
      >
        <ul className="flex flex-col gap-1">
          {sites.map((site) => {
            const host = site.replace(/^https?:\/\//, '').replace(/\/\*$/, '');
            return (
              <li key={site} className="flex items-center justify-between gap-2 text-sm">
                {host}
                <IconButton
                  label={i18n.t('access.remove', [host])}
                  onPress={() => void removeSiteAccess(site)}
                >
                  <CircleX size={16} />
                </IconButton>
              </li>
            );
          })}
        </ul>
      </Show>
    </section>
  );
}
