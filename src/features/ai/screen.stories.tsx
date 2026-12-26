import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useRef } from 'react';
import { expect } from 'storybook/test';
import { hideForPicture, readScreen } from './screen';

// Not a screen: what the AI gets of a page, checked in a real browser. Out of the sidebar.
const TYPED = '4242 4242';
/** The closed shadow roots, which Chrome opens to the extension only (browser.dom). */
const closed = new WeakMap<Element, ShadowRoot>();

function Page() {
  const field = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = field.current!;
    if (closed.has(host)) return;
    const outer = host.attachShadow({ mode: 'closed' });
    closed.set(host, outer);
    outer.innerHTML = `<div data-inner></div>`;
    outer.querySelector('div')!.attachShadow({ mode: 'open' }).innerHTML =
      `<input value="${TYPED}">`;
  }, []);
  return (
    <main>
      <input aria-label="Card" defaultValue={TYPED} />
      <iframe title="Payment" srcDoc={`<input value="${TYPED}">`} />
      <div ref={field} data-testid="shadow" />
      <p style={{ textDecoration: 'line-through' }}>
        Was <b>€80</b> <span style={{ display: 'inline-block' }}>€70</span>
      </p>
      <button>
        Wrap it <b>€5</b>
      </button>
    </main>
  );
}

const meta = {
  title: 'Checks/AI screen',
  component: Page,
  tags: ['!dev'],
  beforeEach: () => {
    browser.dom.openOrClosedShadowRoot = (e) => closed.get(e) ?? e.shadowRoot;
  },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

/** What she typed is out of the picture, wherever it is: a field, a frame, a web component. */
export const NothingTyped: Story = {
  play: async ({ canvas }) => {
    const inner = closed.get(canvas.getByTestId('shadow'))!.querySelector('div')!.shadowRoot!;
    const fields = [canvas.getByLabelText('Card'), inner.querySelector('input')!];
    const ink = (e: Element) => getComputedStyle(e).webkitTextFillColor;
    const before = fields.map(ink);
    const show = hideForPicture();
    for (const f of fields) await expect(ink(f)).toBe('rgba(0, 0, 0, 0)');
    await expect(getComputedStyle(canvas.getByTitle('Payment')).opacity).toBe('0');
    show();
    await expect(fields.map(ink)).toEqual(before);
    await expect(getComputedStyle(canvas.getByTitle('Payment')).opacity).toBe('1');
  },
};

/** An old price is crossed out by a part around it too; a price in a button is the button's. */
export const OldPrices: Story = {
  play: async () => {
    const { parts } = readScreen().screen;
    const part = (text: string) => parts.find((p) => p.text === text)!;
    await expect(part('€80').struck).toBe(true);
    await expect(part('€70').struck).toBe(false); // the line isn't drawn over it
    await expect(part('€5').link).toBe(true);
    await expect(parts.some((p) => p.text.includes(TYPED))).toBe(false);
  },
};
