import { createComposer } from '@/features/selection/composer';
import { createRecBox } from '@/features/selection/recBox';
import { createPicker } from '@/features/selection/picker';
import { createPins } from '@/features/selection/pins';
import { createToolkit } from '@/features/selection/toolkit';
import { recordTrail } from '@/features/selection/trail';
import {
  CONSOLE_EVENT,
  CONSOLE_READY,
  readConsoleEntry,
  SHORTCUTS,
  type FromPage,
  type ToPage,
} from '@/lib/messages';

export default defineContentScript({
  // Registered at runtime, only on sites the reviewer allowed (see lib/sites.ts).
  registration: 'runtime',
  main() {
    const w = window as { __pinpoint?: boolean };
    if (w.__pinpoint) return; // already injected in this page
    w.__pinpoint = true;

    const pins = createPins();
    const composer = createComposer(); // before any call that may shut this script down
    const toolkit = createToolkit();
    // Reloading or updating the extension cuts this copy of the script off from it: every call
    // to the extension then throws "Extension context invalidated". It stops instead, and takes
    // its pins and boxes off the page; the new copy is injected on the next load.
    let alive = true;
    const shutdown = () => {
      if (!alive) return;
      alive = false;
      document.removeEventListener(CONSOLE_EVENT, onConsole);
      document.removeEventListener('pointerdown', check, true);
      document.removeEventListener('keydown', onShortcut, true);
      picker.stop();
      composer.close();
      toolkit.remove();
      recBox.hide();
      pins.set([]);
    };
    const check = () => {
      if (!browser.runtime?.id) shutdown();
    };
    const toExtension = (m: FromPage) => {
      check();
      if (!alive) return;
      try {
        void browser.runtime.sendMessage(m).catch(() => {});
      } catch {
        shutdown();
      }
    };
    // Before a click reaches a pin, which would open its card from the extension.
    document.addEventListener('pointerdown', check, true);
    // MAS-265: the capture tools' shortcuts (SHORTCUTS), when Chrome left them to the page. By the
    // key's place (KeyD), the same letter on QWERTY and AZERTY.
    const onShortcut = (e: KeyboardEvent) => {
      if (!e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey || e.repeat) return;
      const tool = Object.values(SHORTCUTS).find((s) => e.code === `Key${s.key}`);
      if (!tool) return;
      e.preventDefault();
      e.stopPropagation();
      toExtension({ type: 'pinpoint:shortcut', mode: tool.mode });
    };
    document.addEventListener('keydown', onShortcut, true);

    const send = (m: FromPage) => {
      if (m.type === 'pinpoint:select-cancelled') {
        pins.hide(false);
        toolkit.hide(false);
      }
      toExtension(m);
    };
    const picker = createPicker(send);
    // MAS-239: the box being recorded; Esc throws the recording away.
    const recBox = createRecBox(() =>
      toExtension({ type: 'pinpoint:rec-box-cmd', cmd: 'discard' }),
    );
    recordTrail((page, step) => toExtension({ type: 'pinpoint:step', page, step }));
    // UC-50: the page's console entries, from entrypoints/console.ts in the page's own world.
    // The time is this script's: strictly later each time, so entries keep the order printed.
    let last = 0;
    function onConsole(e: Event) {
      const entry = readConsoleEntry((e as CustomEvent).detail);
      if (!entry) return;
      last = Math.max(Date.now(), last + 1);
      toExtension({ type: 'pinpoint:log', entry, at: new Date(last).toISOString() });
    }
    document.addEventListener(CONSOLE_EVENT, onConsole);
    document.dispatchEvent(new CustomEvent(CONSOLE_READY));
    browser.runtime.onMessage.addListener((m: ToPage, _sender, reply) => {
      // Pins stay out of the screenshot: hidden from the selection until the comment box opens,
      // which is after the screenshot.
      if (m.type === 'pinpoint:select-start') {
        pins.hide(true);
        toolkit.hide(true); // out of the screenshot too
        picker.start(m.mode);
      }
      if (m.type === 'pinpoint:select-stop') {
        picker.stop();
        pins.hide(false);
        toolkit.hide(false);
      }
      if (m.type === 'pinpoint:compose') {
        pins.hide(false);
        // The ring goes around the captured rectangle, not the element behind it; the box opens
        // even if the page replaced that element meanwhile.
        if (!picker.area()) return void reply(false);
        composer.open(
          () => {
            const a = picker.area()!;
            return new DOMRect(a.x, a.y, a.width, a.height);
          },
          picker.point,
          m.fixed
            ? undefined
            : {
                move: picker.resize,
                // The comment is saved with this rectangle, and its screenshot cut again.
                end: () => {
                  const area = picker.drawn();
                  if (area) toExtension({ type: 'pinpoint:compose-area', area });
                },
              },
        );
      }
      if (m.type === 'pinpoint:rec-box') recBox.show(m.rect);
      if (m.type === 'pinpoint:rec-box-end') recBox.hide();
      if (m.type === 'pinpoint:compose-close') {
        composer.close();
        pins.hide(false);
      }
      if (m.type === 'pinpoint:pins')
        return void reply({ found: pins.set(m.pins, m.current), width: innerWidth });
      if (m.type === 'pinpoint:reveal') return void reply(pins.reveal(m.id, m.edit));
      reply(true); // ack, so the side panel knows the script is here
    });
    // Listening now: the side panel's first try may have come before this script was on the page.
    toExtension({ type: 'pinpoint:here' });
  },
});
