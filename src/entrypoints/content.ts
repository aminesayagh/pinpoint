import { createComposer } from '@/features/selection/composer';
import { createPicker } from '@/features/selection/picker';
import { createPins } from '@/features/selection/pins';
import { recordTrail } from '@/features/selection/trail';
import {
  CONSOLE_EVENT,
  CONSOLE_READY,
  readConsoleEntry,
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
    const send = (m: FromPage) => {
      if (m.type === 'pinpoint:select-cancelled') pins.hide(false);
      void browser.runtime.sendMessage(m);
    };
    const picker = createPicker(send);
    recordTrail(
      (page, step) =>
        void browser.runtime.sendMessage({ type: 'pinpoint:step', page, step }).catch(() => {}),
    );
    // UC-50: the page's console entries, from entrypoints/console.ts in the page's own world.
    // The time is this script's: strictly later each time, so entries keep the order printed.
    let last = 0;
    document.addEventListener(CONSOLE_EVENT, (e) => {
      const entry = readConsoleEntry((e as CustomEvent).detail);
      if (!entry) return;
      last = Math.max(Date.now(), last + 1);
      const at = new Date(last).toISOString();
      void browser.runtime
        .sendMessage({ type: 'pinpoint:log', entry, at } satisfies FromPage)
        .catch(() => {});
    });
    document.dispatchEvent(new CustomEvent(CONSOLE_READY));
    const composer = createComposer();
    browser.runtime.onMessage.addListener((m: ToPage, _sender, reply) => {
      // Pins stay out of the screenshot: hidden from the selection until the comment box opens,
      // which is after the screenshot.
      if (m.type === 'pinpoint:select-start') {
        pins.hide(true);
        picker.start();
      }
      if (m.type === 'pinpoint:select-stop') {
        picker.stop();
        pins.hide(false);
      }
      if (m.type === 'pinpoint:compose') {
        pins.hide(false);
        const el = picker.selected();
        if (!el?.isConnected) return void reply(false);
        composer.open(() => el.getBoundingClientRect(), picker.point);
      }
      if (m.type === 'pinpoint:compose-close') {
        composer.close();
        pins.hide(false);
      }
      if (m.type === 'pinpoint:pins')
        return void reply({ found: pins.set(m.pins), width: innerWidth });
      if (m.type === 'pinpoint:reveal') return void reply(pins.reveal(m.id));
      reply(true); // ack, so the side panel knows the script is here
    });
  },
});
