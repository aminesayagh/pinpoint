// The page script's side of the private line to an extension frame: see lib/framePort.ts.

/** Loads the frame at `url` and talks to it. Messages sent early wait for it. */
export function connectFrame(
  frame: HTMLIFrameElement,
  url: string,
  onMessage: (m: unknown) => void,
) {
  // The frame's origin, the only one the line is handed to. Read now, inside the callers' guard:
  // after an extension reload it throws.
  const origin = new URL(url).origin;
  // Not `randomUUID()`: it is missing on http:// pages (a staging site).
  const secret = [...crypto.getRandomValues(new Uint8Array(16))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const open = () => {
    const channel = new MessageChannel();
    channel.port1.onmessage = (e) => onMessage(e.data);
    return channel;
  };
  let next = open(); // messages sent before a load wait on it
  let current: MessageChannel | undefined;
  frame.src = `${url}#${secret}`;
  // On every load, a new line: moving the frame (into a modal dialog, and out) reloads it, and an
  // end can be handed over only once.
  frame.addEventListener('load', () => {
    frame.contentWindow?.postMessage({ pinpointPort: secret }, origin, [next.port2]);
    current = next;
    next = open();
  });
  return (m: unknown) => (current ?? next).port1.postMessage(m);
}
