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

/**
 * MAS-223: an extension frame kept loaded between uses, so the comment box and the card open
 * without loading and starting their code each time. `show` opens something in it (useOpened on
 * the frame's side), `hide` empties it; what the frame sends goes to `onMessage` only while the
 * latest opening shows, so a late message of an earlier one (a "close") can't close the next.
 */
export function warmFrame(url: string, onMessage: (m: unknown) => void) {
  const frame = document.createElement('iframe');
  let gen = 0;
  let shown = -1;
  let showing: unknown; // the opening shown now, if any
  const send = connectFrame(frame, url, (m) => {
    const s = (m as { pinpointShown?: number } | undefined)?.pinpointShown;
    if (typeof s === 'number') shown = s;
    else if (shown === gen) onMessage(m);
  });
  // Loaded again while something shows (moved by the site, or its process restarted): it starts
  // empty, so it gets the opening again (after connectFrame's own listener has handed the line).
  let loads = 0;
  frame.addEventListener('load', () => {
    if (loads++ && showing !== undefined) send({ pinpointOpen: showing, gen });
  });
  return {
    frame,
    send,
    show(data: unknown) {
      showing = data;
      send({ pinpointOpen: data, gen: ++gen });
    },
    hide() {
      showing = undefined;
      gen++;
      send('pinpointReset');
    },
  };
}
