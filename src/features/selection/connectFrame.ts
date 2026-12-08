// The page script's side of the private line to an extension frame: see lib/framePort.ts.

/** Loads the frame at `url` and talks to it. Messages sent early wait for it. */
export function connectFrame(
  frame: HTMLIFrameElement,
  url: string,
  onMessage: (m: unknown) => void,
) {
  // The frame runs at the extension's origin: its own id, or the per-session id `use_dynamic_url`
  // may put in `url`. Which one, Chrome doesn't document: the line is offered to each, and a
  // message to an origin the frame isn't at is dropped by the browser. Read now, inside the
  // callers' guard: after an extension reload it throws.
  const origins = [...new Set([`chrome-extension://${browser.runtime.id}`, new URL(url).origin])];
  const secret = crypto.randomUUID();
  const lines = origins.map((origin) => ({ origin, channel: new MessageChannel() }));
  for (const { channel } of lines) channel.port1.onmessage = (e) => onMessage(e.data);
  frame.src = `${url}#${secret}`;
  // Once: an end can be handed over only once. The address is set before the frame is on the
  // page, so its first load is the extension page, not a blank one.
  frame.addEventListener(
    'load',
    () => {
      for (const { origin, channel } of lines)
        frame.contentWindow?.postMessage({ pinpointPort: secret }, origin, [channel.port2]);
    },
    { once: true },
  );
  // To every line: only the one the frame took leads anywhere.
  return (m: unknown) => lines.forEach(({ channel }) => channel.port1.postMessage(m));
}
