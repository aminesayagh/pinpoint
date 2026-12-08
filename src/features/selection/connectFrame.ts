// The page script's side of the private line to an extension frame: see lib/framePort.ts.

/** Loads the frame at `url` and talks to it. Messages sent early wait for it. */
export function connectFrame(
  frame: HTMLIFrameElement,
  url: string,
  onMessage: (m: unknown) => void,
) {
  // The extension's own origin: the frame's document runs there (it reads the extension's
  // database), whatever per-session address `use_dynamic_url` loaded it from. Read now, inside the
  // callers' guard: after an extension reload it throws.
  const origin = `chrome-extension://${browser.runtime.id}`;
  const secret = crypto.randomUUID();
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = (e) => onMessage(e.data);
  frame.src = `${url}#${secret}`;
  // Once: the end can be handed over only once. The address is set before the frame is on the
  // page, so its first load is the extension page, not a blank one.
  frame.addEventListener(
    'load',
    () => frame.contentWindow?.postMessage({ pinpointPort: secret }, origin, [port2]),
    { once: true },
  );
  return (m: unknown) => port1.postMessage(m);
}
