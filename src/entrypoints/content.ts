import { createComposer } from '@/features/selection/composer';
import { createPicker } from '@/features/selection/picker';
import type { FromPage, ToPage } from '@/lib/messages';

/** A saved selector may no longer be valid CSS on this page: then it is not found. */
function find(selector: string) {
  try {
    return document.querySelector(selector);
  } catch {
    return null;
  }
}

export default defineContentScript({
  // Registered at runtime, only on sites the reviewer allowed (see lib/sites.ts).
  registration: 'runtime',
  main() {
    const w = window as { __pinpoint?: boolean };
    if (w.__pinpoint) return; // already injected in this page
    w.__pinpoint = true;

    const send = (m: FromPage) => void browser.runtime.sendMessage(m);
    const picker = createPicker(send);
    const composer = createComposer();
    browser.runtime.onMessage.addListener((m: ToPage, _sender, reply) => {
      if (m.type === 'pinpoint:select-start') picker.start();
      if (m.type === 'pinpoint:select-stop') picker.stop();
      if (m.type === 'pinpoint:compose') {
        const el = picker.selected();
        if (!el?.isConnected) return void reply(false);
        composer.open(() => el.getBoundingClientRect());
      }
      if (m.type === 'pinpoint:compose-close') composer.close();
      if (m.type === 'pinpoint:find')
        return void reply({ found: m.selectors.map((s) => !!find(s)), width: innerWidth });
      // ponytail: scrolls to the element; the pin and its card open with MAS-202.
      if (m.type === 'pinpoint:reveal') {
        const el = find(m.selector);
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return void reply(!!el);
      }
      reply(true); // ack, so the side panel knows the script is here
    });
  },
});
