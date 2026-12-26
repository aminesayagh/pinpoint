import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check, type Check } from '../src/features/ai/backend.ts';
import { withAround } from '../src/features/ai/picture.ts';
import { cents, measurePrices } from '../src/features/ai/prices.ts';
import type { Part } from '../src/features/ai/screen.ts';

/** A bill: each row a name and an amount on the same line, or one text alone. */
function bill(...rows: ([string, string] | string)[]): Part[] {
  const parts: Part[] = [];
  const add = (text: string, x: number, row: number, more: Partial<Part> = {}) =>
    parts.push({
      id: parts.length + 1,
      tag: 'span',
      text,
      box: [x, row * 50, 80, 20],
      up: 0,
      struck: false,
      link: false,
      ...more,
    });
  rows.forEach((r, i) =>
    typeof r === 'string' ? add(r, 0, i) : (add(r[0], 0, i), add(r[1], 400, i)),
  );
  return parts;
}
const says = (parts: Part[], words: RegExp) => measurePrices(parts).some((f) => words.test(f));

test('amounts are read the English and the French way', () => {
  assert.equal(cents('1,284.00'), 128400);
  assert.equal(cents('1\u202f284,00'), 128400);
  assert.equal(cents('1.284'), 128400);
  assert.equal(cents('84,5'), 8450);
  assert.equal(cents('0.05'), 5);
});

test('a total is compared with its lines', () => {
  assert.ok(says(bill(['Shirt', '€28'], ['Shoes', '€40'], ['Total', '€72']), /difference of 4.00/));
  assert.ok(says(bill(['Shirt', '28,00 €'], ['Shoes', '40,00 €'], ['Total', '68,00 €']), /equal/));
  assert.ok(says(bill(['Shoes', '€80'], ['Discount', '−€20'], ['Total', '€60']), /equal/));
  assert.ok(
    says(
      bill(['A', '€28'], ['B', '€40'], ['Subtotal', '€68'], ['Delivery', '€5'], ['Total', '€73']),
      /\[10\].*equal/,
    ),
    'what follows a subtotal is added to it',
  );
  assert.ok(says(bill(['Shirt, 3 × €20', '€20'], ['Total', '€20']), /3 × €20 = 60.00/));
});

test('a promise is compared with the bill, a condition is not a line of it', () => {
  const lines: [string, string][] = [['Shirt', '€28'], ['Delivery', '€4.90'], ['Total', '€32.90']]; // prettier-ignore
  assert.ok(says(bill('Free delivery on every order', ...lines), /promise to compare/));
  assert.ok(!says(bill('Free delivery over €100', ...lines), /promise to compare/));
  assert.ok(says(bill('Free delivery over €100', ...lines), /equal/));
});

test('an amount repeated by the part around it is counted once', () => {
  const [inside] = bill('€28');
  const parts = [
    { ...inside!, up: 0 },
    { ...inside!, id: 2, up: 1 },
  ];
  assert.equal(measurePrices(parts).length, 1);
  assert.deepEqual(measurePrices(bill('About us')), ['no amount found in the text of this screen']);
});

test('a quantity before a price is not a part of it', () => {
  const parts = bill('Shoes 2 499,00 €', ['Bag', '10,00 €'], ['Total', '509,00 €']);
  const price = { ...parts[0]!, id: 6, text: '499,00 €', up: 1 };
  assert.ok(says([...parts, price], /equal/));
});

test('a dash between two prices is a range, not a line of the bill', () => {
  assert.ok(!says(bill('From €10 – €20'), /– €20 \(/));
  for (const range of ['€10 – €20', '€10-€20', '10 € – 20 €'])
    assert.ok(says(bill(range, ['Hat', '€5'], ['Bag', '€7'], ['Total', '€12']), /equal/), range);
  assert.ok(says(bill('Shoes €50 -€20', ['Total', '€30']), /equal/), 'a discount stays one');
});

test('each currency adds up apart', () => {
  const both = bill('Shoes €50 ($55)', 'Bag €10 ($11)', 'Total €60 ($66)');
  assert.equal(measurePrices(both).filter((f) => /: equal/.test(f)).length, 2);
  assert.ok(!says(both, /difference/));
});

test('a comment keeps what is around its part, inside the screen', () => {
  const screen = { width: 1000, height: 700 };
  assert.deepEqual(withAround({ x: 960, y: 0, width: 40, height: 20 }, screen), {
    x: 520,
    y: 0,
    width: 480,
    height: 200,
  });
  assert.deepEqual(withAround({ x: 0, y: 0, width: 300, height: 100 }, { width: 390, height: 844 }), {
    x: 0,
    y: 0,
    width: 390,
    height: 200,
  }); // prettier-ignore
});

test('a check that fails or is cut short is never "nothing to report"', async () => {
  const asked: Check = { title: '', parts: [], measured: [], known: [], language: 'en' };
  const real = globalThis.fetch;
  const answers = (...events: object[]) => {
    globalThis.fetch = async (_url, init) => {
      const { threadId, runId } = JSON.parse(String(init?.body));
      const sent = events.map(
        (e) => `data: ${JSON.stringify('name' in e ? e : { threadId, runId, ...e })}\n\n`,
      );
      return new Response(sent.join(''), { headers: { 'content-type': 'text/event-stream' } });
    };
    return check(1, asked, { data: 'aGk=', mimeType: 'image/webp', width: 9, height: 9 });
  };
  const start = { type: 'RUN_STARTED' };
  const value = { part: 1, text: 'a', why_it_matters: 'b', developer_text: 'c' };
  try {
    assert.deepEqual(await answers(start, { type: 'RUN_FINISHED' }), []);
    assert.deepEqual(
      await answers(start, { type: 'CUSTOM', name: 'problem', value }, { type: 'RUN_FINISHED' }),
      [value],
    );
    await assert.rejects(answers(start, { type: 'RUN_ERROR', message: 'busy' }), /busy/);
    await assert.rejects(answers(start));
    globalThis.fetch = () => Promise.reject(new TypeError('no server'));
    await assert.rejects(
      check(1, asked, { data: '', mimeType: 'image/webp', width: 9, height: 9 }),
    );
  } finally {
    globalThis.fetch = real;
  }
});
