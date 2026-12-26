// Choosing on the page (design: Choosing on the page): from a tool of the toolkit to the comment
// box. The page script itself draws here (picker.ts, recBox.ts, resize.ts), over an invented shop:
// it takes the whole window, so each state is a story of its own.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useRef, useState } from 'react';
import { UNSAFE_PortalProvider } from 'react-aria';
import { expect, fn, mocked, userEvent, waitFor, within } from 'storybook/test';
import { i18n } from '#i18n';
import { Composer } from '@/entrypoints/composer/Composer';
import { useTeamMembers } from '@/features/board/useMentions';
import { ToolkitBar, type Tool } from '@/features/toolkit/ToolkitBar';
import { MSG } from '@/lib/messageNames';
import { fakeBackground, members } from '../../../.storybook/fakes';
import { placeBeside } from './float';
import { createPicker } from './picker';
import { createRecBox } from './recBox';
import { addHandles, handleCss } from './resize';

/** The box closes once saved or cancelled, as its frame does on a real page. */
let closeBox = () => {};

const SHOP = ['Boots', 'Coat', 'Bag', 'Scarf'];

/** The part she chose, lit, its four corners to drag; its pin, and the comment box beside it. */
function Chosen({ rect, onRect }: { rect: DOMRect; onRect: (r: DOMRect) => void }) {
  const point = !rect.width;
  const outline = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const now = useRef(rect);
  useEffect(() => void (now.current = rect), [rect]);
  useEffect(() => {
    if (outline.current) addHandles(outline.current, () => now.current, onRect, onRect);
  }, [onRect]);
  // Placed once, as on a real page: resizing the part doesn't move the box she writes in.
  useEffect(
    () => void placeBeside(now.current, box.current!, { gap: point ? 24 : 8, pad: 0 }),
    [point],
  );
  const pin = point
    ? { left: rect.x - 16, top: rect.y - 16 }
    : { left: rect.right + 8, top: Math.max(rect.top - 40, 8) };
  return (
    <>
      <style>{handleCss('.chosen')}</style>
      {!point && (
        <div
          ref={outline}
          data-testid="chosen"
          className="chosen fixed rounded-(--pp-radius-mark) border-2 border-accent"
          style={{
            left: rect.x,
            top: rect.y,
            width: rect.width,
            height: rect.height,
            boxShadow: '0 0 0 100vmax var(--pp-color-veil)',
          }}
        />
      )}
      <span
        className="fixed grid size-8 place-items-center rounded-full border-2 border-white bg-accent font-semibold text-accent-foreground"
        style={pin}
      >
        4
      </span>
      <div ref={box} className="fixed w-80">
        <Composer recorded={false} ai drop={false} />
      </div>
    </>
  );
}

function Page({ start }: { start?: Tool }) {
  const [tool, setTool] = useState<Tool>();
  const [chosen, setChosen] = useState<DOMRect>();
  const [recording, setRecording] = useState<'on' | 'paused'>();
  const [seconds, setSeconds] = useState(0);
  const [over, setOver] = useState<HTMLDivElement | null>(null);
  const script = useRef<{ choose: (t?: Tool) => void; save: () => void }>(null);

  useEffect(() => {
    if (!over) return;
    let mode: Tool | undefined;
    const recBox = createRecBox(() => save());
    const save = () => (recBox.hide(), setRecording(undefined));
    const picker = createPicker((m) => {
      picker.stop();
      setTool(undefined);
      if (m.type !== MSG.selected) return;
      if (mode === 'record') {
        recBox.show(m.rect);
        setSeconds(0);
        setRecording('on');
      } else setChosen(new DOMRect(m.rect.x, m.rect.y, m.rect.width, m.rect.height));
    });
    const choose = (t?: Tool) => {
      mode = t;
      picker.stop();
      setTool(t);
      setChosen(undefined);
      if (!t) return;
      picker.start(t);
      // The toolkit stays over the dimmed page: she can take another tool, or none.
      over.hidePopover();
      over.showPopover();
    };
    script.current = { choose, save };
    closeBox = () => setChosen(undefined);
    over.showPopover();
    if (start) choose(start);
    return () => (picker.stop(), recBox.hide());
  }, [over, start]);
  useEffect(() => {
    if (recording !== 'on') return;
    const tick = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(tick);
  }, [recording]);

  return (
    <div className="-m-4 min-h-screen bg-white px-10 pt-8 text-sm text-neutral-900">
      <h1 className="text-3xl font-bold">Autumn collection</h1>
      <p className="mt-1">New arrivals, in stores and online from Monday.</p>
      <div className="mt-6 flex w-fit gap-2 font-semibold" data-testid="products">
        {SHOP.map((name, n) => (
          <div key={name} data-testid={name} className="flex w-32 flex-col gap-2 p-2">
            <span
              className="pointer-events-none h-28 rounded-lg"
              style={{ background: `oklch(0.7 0.17 ${70 + n * 90})` }}
            />
            <span className="pointer-events-none">{name} · 45 €</span>
          </div>
        ))}
      </div>
      {chosen && <Chosen rect={chosen} onRect={setChosen} />}
      <div
        ref={setOver}
        popover="manual"
        className="pointer-events-none fixed inset-0 size-full max-h-none max-w-none overflow-visible border-0 bg-transparent p-0 *:pointer-events-auto"
      >
        <UNSAFE_PortalProvider getContainer={() => over}>
          <div className="absolute bottom-6 left-1/2 -translate-x-1/2">
            {/* Gone while she writes: it could cover the part she chose. */}
            {!chosen && (
              <ToolkitBar
                counts={{ laptop: 2, tablet: 1, phone: 1 }}
                size="laptop"
                tool={tool}
                video={recording && { seconds, paused: recording === 'paused' }}
                onTool={(t) => script.current?.choose(t)}
                onSize={fn()}
                onChat={fn()}
                onDone={fn()}
                onVideo={(action) =>
                  action === 'save'
                    ? script.current?.save()
                    : setRecording(action === 'pause' ? 'paused' : 'on')
                }
              />
            )}
          </div>
        </UNSAFE_PortalProvider>
      </div>
    </div>
  );
}

const meta = {
  title: 'Page/Choosing',
  component: Page,
  parameters: { layout: 'fullscreen' },
  beforeEach: () => {
    mocked(useTeamMembers).mockReturnValue(members);
    const closes = () => {
      closeBox();
      return true;
    };
    fakeBackground({ [MSG.composeSave]: closes, [MSG.composeCancel]: closes });
  },
} satisfies Meta<typeof Page>;
export default meta;
type Story = StoryObj<typeof meta>;

const overlay = () => document.querySelector<HTMLElement>('pinpoint-overlay')!;
/** The mouse, at places of the page: the page script reads real coordinates. */
async function mouse(...steps: ['move' | 'down' | 'up', number, number][]) {
  await waitFor(() => expect(overlay()).not.toBeNull());
  const layer = overlay();
  layer.setPointerCapture = () => {}; // no real mouse to capture in a test
  for (const [step, clientX, clientY] of steps)
    layer.dispatchEvent(
      new PointerEvent(`pointer${step}`, { clientX, clientY, bubbles: true, cancelable: true }),
    );
}
const at = (canvas: ReturnType<typeof within>, name: string) =>
  canvas.getByTestId(name).getBoundingClientRect();
const lit = () => overlay().classList.contains('dragging');
/** Its names, under the pictures. */
const names = (canvas: ReturnType<typeof within>) => {
  const a = at(canvas, 'Coat');
  const b = at(canvas, 'Bag');
  return { x: a.left, y: a.bottom - 34, right: b.right, bottom: b.bottom };
};

/** To try by hand: every tool, Esc, a tool pressed again, the corners, a recording. */
export const TryIt: Story = {};

export const J01Pin: Story = {
  name: 'J01 a pin, anywhere',
  args: { start: 'pin' },
  play: async () => {
    await mouse(['move', 300, 300]);
    await expect(lit()).toBe(false);
    await expect(getComputedStyle(overlay()).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    await expect(getComputedStyle(overlay()).cursor).toMatch(/^url\(.+crosshair$/);
  },
};

export const J02Element: Story = {
  name: 'J02 the mouse is on an element',
  args: { start: 'element' },
  play: async ({ canvas }) => {
    const r = at(canvas, 'Boots');
    await mouse(['move', r.x + 60, r.y + 60]);
    await expect(lit()).toBe(true);
  },
};

export const J03Several: Story = {
  name: 'J03 she drags around several',
  args: { start: 'element' },
  play: async ({ canvas }) => {
    const r = at(canvas, 'products');
    await mouse(
      ['down', r.x + 40, r.y + 30],
      ['move', r.x + 60, r.y + 40],
      ['move', r.right - 50, r.y + 100],
    );
    await expect(lit()).toBe(true);
  },
};

export const J04Area: Story = {
  name: 'J04 before she draws',
  args: { start: 'area' },
  play: async () => {
    await mouse(['move', 300, 300]);
    await expect(lit()).toBe(false);
    await expect(getComputedStyle(overlay()).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
  },
};

const draw = async (canvas: ReturnType<typeof within>, release = false) => {
  const r = names(canvas);
  await mouse(['down', r.x, r.y], ['move', r.right, r.bottom]);
  await expect(lit()).toBe(true);
  if (release) await mouse(['up', r.right, r.bottom]);
  return r;
};

export const J05Drawing: Story = {
  name: 'J05 while she draws',
  args: { start: 'area' },
  play: async ({ canvas }) => void (await draw(canvas)),
};

export const J06Drawn: Story = {
  name: 'J06 drawn, she can resize it',
  args: { start: 'area' },
  play: async ({ canvas }) => {
    const r = await draw(canvas, true);
    const box = (await canvas.findByTestId('chosen')).getBoundingClientRect();
    await expect(Math.round(box.width)).toBe(Math.round(r.right - r.x));
    await waitFor(() => expect(canvas.getByTestId('chosen').querySelectorAll('i')).toHaveLength(4));
    await canvas.findByRole('combobox');
    await expect(canvas.queryByRole('button', { name: i18n.t('toolkit.doneLabel') })).toBeNull();
  },
};

export const J07DrawingAVideo: Story = {
  name: 'J07 a video, while she draws',
  args: { start: 'record' },
  play: async ({ canvas }) => void (await draw(canvas)),
};

export const J08Recording: Story = {
  name: 'J08 it is recording',
  args: { start: 'record' },
  play: async ({ canvas }) => {
    await draw(canvas, true);
    await waitFor(() => expect(document.querySelector('pinpoint-rec-box')).not.toBeNull());
    await expect(overlay()).toBeNull();
  },
};

/** Saved: the box closes, and the toolkit is back. */
export const Saved: Story = {
  args: { start: 'area' },
  play: async ({ canvas }) => {
    await draw(canvas, true);
    await userEvent.type(await canvas.findByRole('combobox'), 'Too small{Enter}');
    await canvas.findByRole('button', { name: i18n.t('toolkit.doneLabel') });
    await expect(canvas.queryByRole('combobox')).toBeNull();
  },
};

/** Esc, or the same tool pressed again: nothing is chosen, the page is as before. */
export const Cancel: Story = {
  play: async ({ canvas }) => {
    const area = await canvas.findByRole('button', {
      name: new RegExp(i18n.t('toolkit.drawArea')),
    });
    await userEvent.click(area);
    await waitFor(() => expect(overlay()).not.toBeNull());
    await userEvent.click(area);
    await waitFor(() => expect(overlay()).toBeNull());
    await userEvent.click(area);
    await waitFor(() => expect(overlay()).not.toBeNull());
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(overlay()).toBeNull());
  },
};
