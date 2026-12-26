import { i18n } from '#i18n';
import { LANG } from './locale.ts';

/** A date: "Sep 12" this year, "Sep 12, 2025" another one (C72, C73). */
export function shortDate(date: Date, now = new Date(), lang = LANG) {
  const year = date.getFullYear() === now.getFullYear() ? undefined : 'numeric';
  return date.toLocaleDateString(lang, { month: 'short', day: 'numeric', year });
}

/** Midnight of the day, in local time. */
const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/**
 * "just now", "29 min ago", "3 h ago", then by calendar day: "yesterday", "3 days ago", and a
 * date from the seventh day (C67 to C73). Minutes and hours come from the locale files: Intl's
 * short style writes "29 min. ago".
 */
export function ago(iso: string, now = Date.now(), lang = LANG) {
  const at = new Date(iso);
  const s = (now - at.getTime()) / 1000;
  if (s < 60) return i18n.t('common.justNow');
  if (s < 3_600) return i18n.t('common.minutesAgo', [String(Math.floor(s / 60))]);
  if (s < 86_400) return i18n.t('common.hoursAgo', [String(Math.floor(s / 3_600))]);
  // Math.round: a day is 23 or 25 hours when the clock changes.
  const days = Math.round((day(new Date(now)) - day(at)) / 86_400_000);
  if (days <= 1) return i18n.t('common.yesterday');
  if (days < 7) return i18n.t('common.daysAgo', [String(days)]);
  return shortDate(at, new Date(now), lang);
}
