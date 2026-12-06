import { useEffect, useState } from 'react';

// Browser preferences in chrome.storage.local (MAS-72). The board connection and the
// configuration live in the database (lib/db.ts, MAS-211).
export interface Settings {
  /** Sites the reviewer allowed, as match patterns (`http://localhost/*`). See lib/sites.ts. */
  allowed_sites?: string[];
}

export async function getSettings(): Promise<Settings> {
  return (await browser.storage.local.get(null)) as Settings;
}

export async function saveSettings(patch: Partial<Settings>) {
  const remove = Object.keys(patch).filter((k) => patch[k as keyof Settings] === undefined);
  if (remove.length) await browser.storage.local.remove(remove);
  await browser.storage.local.set(patch);
}

/** Current settings, kept in sync with chrome.storage. Undefined while loading. */
export function useSettings() {
  const [settings, setSettings] = useState<Settings>();
  useEffect(() => {
    const load = () => void getSettings().then(setSettings);
    load();
    browser.storage.local.onChanged.addListener(load);
    return () => browser.storage.local.onChanged.removeListener(load);
  }, []);
  return settings;
}
