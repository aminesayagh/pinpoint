import { createReader } from '@/features/ai/page';
import { createComposer } from '@/features/selection/composer';
import { createRecBox } from '@/features/selection/recBox';
import { createPicker } from '@/features/selection/picker';
import { createPins } from '@/features/selection/pins';
import { createToolkit } from '@/features/selection/toolkit';
import { createViewer } from '@/features/selection/viewer';
import { recordTrail } from '@/features/selection/trail';
import {
  CONSOLE_EVENT,
  CONSOLE_READY,
  listen,
  readConsoleEntry,
  SHORTCUTS,
  toExtension,
  type FromPage,
  type ToPage,
} from '@/lib/messages';
import { MSG } from '@/lib/messageNames';

export default defineContentScript({
  // Registered at runtime, only on sites the reviewer allowed (see lib/sites.ts).
  registration: 'runtime',
  main() {
    const w = window as { __pinpoint?: boolean };
    if (w.__pinpoint) return; // already injected in this page
    w.__pinpoint = true;

    const pins = createPins();
    // Before any call that may shut this script down. The toolkit comes back once the box is gone.
    const composer = createComposer(() => toolkit.hide(false));
    const toolkit = createToolkit();
    const reader = createReader();
    // A media clicked in the side panel, shown over this page.
    const viewer = createViewer();
    // Reloading or updating the extension cuts this copy of the script off from it: every call
    // to the extension then throws "Extension context invalidated". It stops instead, and takes
    // its pins and boxes off the page; the new copy is injected on the next load.
    let alive = true;
    let stopListening = () => {}; // set once the listener below is on
    const shutdown = () => {
      if (!alive) return;
      alive = false;
      document.removeEventListener(CONSOLE_EVENT, onConsole);
      document.removeEventListener('pointerdown', check, true);
      document.removeEventListener('keydown', onShortcut, true);
      picker.stop();
      composer.dispose();
      viewer.dispose();
      toolkit.remove();
      recBox.hide();
      pins.set([]);
      // Last, and guarded: once the extension is reloaded, the runtime itself may be gone.
      try {
        stopListening();
      } catch {
        /* cut off already */
      }
    };
    const check = () => {
      if (!browser.runtime?.id) shutdown();
    };
    // Not once the extension was reloaded: this script is then cut off.
    const tell = (m: FromPage) => {
      check();
      if (alive) void toExtension(m);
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
      tell({ type: MSG.shortcut, mode: tool.mode });
    };
    document.addEventListener('keydown', onShortcut, true);

    const send = (m: FromPage) => {
      if (m.type === MSG.selectCancelled) {
        pins.hide(false);
        toolkit.hide(false);
      }
      tell(m);
    };
    const picker = createPicker(send);
    // MAS-239: the box being recorded; Esc throws the recording away.
    const recBox = createRecBox(() => tell({ type: MSG.recBoxCmd, cmd: 'discard' }));
    recordTrail((page, step) => tell({ type: MSG.step, page, step }));
    // UC-50: the page's console entries, from entrypoints/console.ts in the page's own world.
    // The time is this script's: strictly later each time, so entries keep the order printed.
    let last = 0;
    function onConsole(e: Event) {
      const entry = readConsoleEntry((e as CustomEvent).detail);
      if (!entry) return;
      last = Math.max(Date.now(), last + 1);
      tell({ type: MSG.log, entry, at: new Date(last).toISOString() });
    }
    document.addEventListener(CONSOLE_EVENT, onConsole);
    document.dispatchEvent(new CustomEvent(CONSOLE_READY));
    stopListening = listen<ToPage>((m, _sender, reply) => {
      // MAS-300: the site removed: nothing more recorded, and a later allow injects a new copy.
      if (m.type === MSG.siteRemoved) {
        shutdown();
        w.__pinpoint = false;
        return;
      }
      // Pins stay out of the screenshot: hidden from the selection until the comment box opens,
      // which is after the screenshot.
      if (m.type === MSG.selectStart) {
        viewer.close(); // a media open over the page: out of the screenshot
        pins.hide(true);
        toolkit.hide(true); // out of the screenshot too
        picker.start(m.mode);
        composer.prewarm(); // its frame loads while the reviewer picks (MAS-223)
      }
      if (m.type === MSG.selectStop) {
        picker.stop();
        pins.hide(false);
        // MAS-263: it stays hidden while the comment box is open; nothing in it is needed then.
        if (!m.boxNext) toolkit.hide(false);
      }
      if (m.type === MSG.compose) {
        pins.hide(false);
        // The ring goes around the captured rectangle, not the element behind it; the box opens
        // even if the page replaced that element meanwhile.
        if (!picker.area()) {
          toolkit.hide(false);
          return void reply(false);
        }
        toolkit.hide(true); // also when the box comes from the right-click menu
        composer.open(
          () => {
            const a = picker.area()!;
            return new DOMRect(a.x, a.y, a.width, a.height);
          },
          m.fixed
            ? undefined
            : {
                move: picker.resize,
                // The comment is saved with this rectangle, and its screenshot cut again.
                end: () => {
                  const area = picker.drawn();
                  if (area) tell({ type: MSG.composeArea, area });
                },
              },
        );
      }
      if (m.type === MSG.recBox) recBox.show(m.rect);
      if (m.type === MSG.recBoxEnd) recBox.hide();
      if (m.type === MSG.composeClose) {
        composer.close();
        pins.hide(false);
      }
      if (m.type === MSG.readScreen) {
        void reader.read(m.read, m.agent).then(reply, () => reply(undefined));
        return true; // the answer comes later
      }
      if (m.type === MSG.pictureTaken) return void reply(reader.shown(m.read));
      if (m.type === MSG.describeParts) return void reply(reader.describe(m.read, m.parts));
      if (m.type === MSG.pins) return void reply({ found: pins.set(m.pins, m.current) });
      if (m.type === MSG.reveal) return void reply(pins.reveal(m.id, m.edit));
      reply(true); // ack, so the side panel knows the script is here
    });
    // Listening now: the side panel's first try may have come before this script was on the page.
    tell({ type: MSG.here });
  },
});
