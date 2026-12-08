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
  // Not `randomUUID()`: it is missing on http:// pages (a staging site).
  const secret = [...crypto.getRandomValues(new Uint8Array(16))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const open = () =>
    origins.map((origin) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = (e) => onMessage(e.data);
      return { origin, channel };
    });
  let lines = open();
  frame.src = `${url}#${secret}`;
  // On every load, new lines: moving the frame (into a modal dialog, and out) reloads it, and an
  // end can be handed over only once. Messages sent before a load wait on the lines it gets.
  frame.addEventListener('load', () => {
    for (const { origin, channel } of lines)
      frame.contentWindow?.postMessage({ pinpointPort: secret }, origin, [channel.port2]);
    const sent = lines;
    lines = open();
    current = sent;
  });
  let current: typeof lines = [];
  // To the lines the frame took: only one of them leads anywhere. Before the first load, queued
  // on the lines it will get.
  return (m: unknown) =>
    (current.length ? current : lines).forEach(({ channel }) => channel.port1.postMessage(m));
}
