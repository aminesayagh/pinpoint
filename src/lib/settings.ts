import { useEffect, useState } from 'react';

import type { LinearAuth } from '@/features/linear/oauth';

// Small preferences in chrome.storage.local (MAS-72), and the Linear OAuth tokens (MAS-191).
export interface Settings {
  linear_auth?: LinearAuth;
  default_linear_team_id?: string;
  default_linear_project_id?: string;
  default_linear_priority?: number; // 0 none, 1 urgent … 4 low
  default_linear_label_ids?: string[];
  /** UC-85: the issues offered to start a session from, by field and value (MAS-196 lists them). */
  issue_filters?: { field: string; value: string }[];
  /** UC-90: "[page title] · [first line]" when unset. */
  title_template?: string;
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
