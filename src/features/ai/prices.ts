// The tool of the Prices agent: code finds the amounts and does the sums, the agent judges them.
import type { Part } from './screen.ts';

const CURRENCY: Record<string, string> = {
  '€': 'EUR',
  $: 'USD',
  '£': 'GBP',
  EUR: 'EUR',
  USD: 'USD',
  GBP: 'GBP',
  MAD: 'MAD',
  DH: 'MAD',
  CHF: 'CHF',
};
const SIGN = Object.keys(CURRENCY)
  .map((c) => c.replace('$', '\\$'))
  .join('|');
const NUMBER = String.raw`\d{1,3}(?:[ \u00a0\u202f.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?`;
const AMOUNT = new RegExp(
  `([-−–]\\s?)?(?:(${SIGN})\\s?(${NUMBER})|(${NUMBER})\\s?(${SIGN})(?![A-Za-z]))`,
  'g',
);
// \b only knows plain letters: \p{L} keeps "sous-total" and accents right.
const TOTAL = /(?<![\p{L}-])total(?!\p{L})|to pay|amount due|balance due|à payer|montant dû/iu;
const FREE = /(?<!\p{L})(free|gratuit(?:e|s|es)?|offert(?:e|s|es)?)(?!\p{L})/iu;
const DELIVERY = /deliver|shipping|livraison|expédition/i;
const UNIT = /[x×]\s*$/;

interface Amount {
  part: Part;
  text: string;
  start: number;
  currency: string;
  cents: number;
  label: string;
}

/** 1,284.00 · 1 284,00 · 1.284 · 84,5 → cents. */
export function cents(number: string): number {
  const parts = number.split(/[ \u00a0\u202f.,]/);
  const decimals = parts.length > 1 && parts.at(-1)!.length < 3 ? parts.pop()! : '';
  return Number(parts.join('')) * 100 + Number(decimals.padEnd(2, '0'));
}

const money = (value: number, currency: string) => `${(value / 100).toFixed(2)} ${currency}`;
const middle = (p: Part) => p.box[1] + p.box[3] / 2;
const sameLine = (a: Part, b: Part) => Math.abs(middle(a) - middle(b)) < 12;
const bare = (s: string) => s.replace(/^[-−–\s]+/, '');
const has = (re: RegExp, s: string) => new RegExp(re.source, re.flags.replace('g', '')).test(s);

/** Every amount once, on the smallest part that shows it, in reading order. */
function amounts(parts: Part[]): Amount[] {
  const found: Amount[] = [];
  for (const part of parts)
    for (const m of part.text.matchAll(AMOUNT)) {
      const label = parts
        .filter(
          (o) => o !== part && o.box[0] < part.box[0] && sameLine(o, part) && !has(AMOUNT, o.text),
        )
        .map((o) => o.text)
        .join(' ');
      found.push({
        part,
        text: m[0],
        start: m.index,
        currency: CURRENCY[(m[2] ?? m[5])!]!,
        cents: cents((m[3] ?? m[4])!) * (m[1] ? -1 : 1),
        label: (label || part.text).slice(0, 80),
      });
    }
  // A part repeats the amounts of the parts inside it: drop those copies.
  const copies = new Set<Amount>();
  for (const a of found)
    for (let up = a.part.up; up; up = parts[up - 1]?.up ?? 0) {
      const twin = found.find(
        (b) => !copies.has(b) && b.part.id === up && bare(b.text) === bare(a.text),
      );
      if (twin) copies.add(twin);
    }
  const row = (a: Amount) => Math.round(a.part.box[1] / 12);
  return found
    .filter((a) => !copies.has(a))
    .sort((a, b) => row(a) - row(b) || a.part.box[0] - b.part.box[0] || a.start - b.start);
}

/** What the tool measured, one fact a line, each with the id of its part. */
export function measurePrices(parts: Part[]): string[] {
  const seen = amounts(parts);
  if (!seen.length) return ['no amount found in the text of this screen'];
  const facts: string[] = [];
  const before = (a: Amount) => a.part.text.slice(0, a.start);
  const plain = (a: Amount) => !a.part.struck && !a.part.link;
  const isTotal = (a: Amount) =>
    plain(a) && TOTAL.test(a.label) && !/sous-total|subtotal/i.test(a.label);

  for (const a of seen) {
    const state = a.part.struck ? 'crossed out, ' : a.part.link ? 'on a button, ' : '';
    facts.push(`[${a.part.id}] ${a.text} (${state}${a.currency}) for: ${a.label}`);
    const times = /(\d+)\s*[x×]\s*$/.exec(before(a));
    if (times)
      facts.push(
        `[${a.part.id}] calculation: ${times[1]} × ${a.text} = ${money(Number(times[1]) * a.cents, a.currency)}`,
      );
  }

  let lines: Amount[] = [];
  for (const a of seen.filter(plain)) {
    if (/sous-total|subtotal/i.test(a.label) || isTotal(a)) {
      if (lines.length > 1) {
        const added = lines.reduce((sum, l) => sum + l.cents, 0);
        const verdict =
          added === a.cents
            ? 'equal'
            : `a difference of ${money(Math.abs(a.cents - added), a.currency)}`;
        facts.push(
          `[${a.part.id}] calculation: the ${lines.length} amounts above add up to ${money(added, a.currency)}, ` +
            `the total shows ${a.text}: ${verdict}. Amounts added: ${lines.map((l) => l.text).join(', ')}`,
        );
      }
      // What follows a subtotal is added to it.
      lines = isTotal(a) ? [] : [a];
    } else if (!UNIT.test(before(a)) && !(a.cents > 0 && FREE.test(a.label))) lines.push(a);
    // Not lines of the bill: a unit price, and a condition such as "free delivery over €100".
  }

  const last = seen.filter(isTotal).at(-1);
  if (last)
    for (const a of seen)
      if (a.cents > last.cents && a.currency === last.currency && !a.part.struck)
        facts.push(`[${a.part.id}] calculation: ${a.text} is more than the total of ${last.text}`);

  const promise = parts.find(
    (p) => FREE.test(p.text) && DELIVERY.test(p.text) && !has(AMOUNT, p.text),
  );
  const charged = seen.find(
    (a) => plain(a) && a.cents > 0 && DELIVERY.test(a.label) && !FREE.test(a.label),
  );
  if (promise && charged)
    facts.push(
      `[${charged.part.id}] a promise to compare: part ${promise.id} says "${promise.text.slice(0, 120)}", and ${charged.label} costs ${charged.text}`,
    );

  const currencies = [...new Set(seen.map((a) => a.currency))].sort();
  if (currencies.length > 1)
    facts.push(`${currencies.length} currencies on the same screen: ${currencies.join(', ')}`);
  return facts.slice(0, 300).map((f) => f.slice(0, 1000));
}
