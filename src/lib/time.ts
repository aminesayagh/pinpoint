import { i18n } from '#i18n';
import { LANG } from './locale.ts';
const rtf = new Intl.RelativeTimeFormat(LANG, { numeric: 'auto' });
const STEPS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 31_536_000],
  ['month', 2_592_000],
  ['week', 604_800],
  ['day', 86_400],
  ['hour', 3_600],
  ['minute', 60],
];

/** "3 days ago", "29 minutes ago", "now". */
export function ago(iso: string, now = Date.now()) {
  const s = (now - Date.parse(iso)) / 1000;
  for (const [unit, size] of STEPS) if (s >= size) return rtf.format(-Math.floor(s / size), unit);
  return i18n.t('common.justNow');
}
