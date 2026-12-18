import { useSyncExternalStore } from 'react';
// The frame's side of a private line between the page script and one of its extension frames
// (MAS-246): the toolkit, the comment box, the card. `window.postMessage` goes through the page's own window, where the
// site's scripts listen too: they would learn that Pinpoint is there, and whether a review runs.
// Instead the page script hands the frame one end of a MessageChannel, posted to the extension's
// origin only. A secret in the frame's address (its #fragment, which the site can't read: the frame
// sits in a closed shadow root, at another origin) tells the frame the real end from one a site
// could post first.

/** The page script's end, once it arrives; messages sent before then wait. */
let port: MessagePort | undefined;
const waiting: unknown[] = [];
const listeners = new Set<(m: unknown) => void>();
// Messages that came before anyone listened (React not started yet): handed to the first listener.
const inbox: unknown[] = [];
const secret = location.hash.slice(1);
// Registered as the frame's code loads, before its `load` event, when the page script posts.
if (secret)
  window.addEventListener('message', (e) => {
    if (port || e.source !== parent || e.ports.length !== 1) return;
    if ((e.data as { pinpointPort?: string })?.pinpointPort !== secret) return;
    const [p] = e.ports as [MessagePort];
    p.onmessage = (m) =>
      listeners.size ? listeners.forEach((l) => l(m.data)) : void inbox.push(m.data);
    waiting.splice(0).forEach((m) => p.postMessage(m));
    port = p;
  });

export function toPage(m: unknown) {
  if (port) port.postMessage(m);
  else waiting.push(m);
}

/** Listens to the page script; returns the way to stop. */
export function fromPage(listener: (m: unknown) => void) {
  listeners.add(listener);
  inbox.splice(0).forEach(listener);
  return () => void listeners.delete(listener);
}

/**
 * MAS-223: a frame kept loaded between uses (warmFrame in connectFrame.ts) shows what the page
 * opens in it, and nothing once it is closed. Listened to from the frame's start, not from React's
 * first effect: an opening sent as the frame loads is never missed. Each opening (`gen`) is told
 * back to the page at once, before anything it draws: the page then drops what an earlier opening
 * still sends.
 */
let opened: { gen: number; data: unknown } | undefined;
const openWatchers = new Set<() => void>();
if (secret)
  fromPage((m) => {
    if (m === 'pinpointReset') opened = undefined;
    else {
      const o = m as { pinpointOpen?: unknown; gen?: number } | undefined;
      if (typeof o?.gen !== 'number' || !('pinpointOpen' in o)) return;
      if (opened?.gen === o.gen) return; // sent again after the frame reloaded: already shown
      toPage({ pinpointShown: o.gen });
      opened = { gen: o.gen, data: o.pinpointOpen };
    }
    openWatchers.forEach((w) => w());
  });

export function useOpened<T>() {
  return useSyncExternalStore(
    (w) => (openWatchers.add(w), () => void openWatchers.delete(w)),
    () => opened,
  ) as { gen: number; data: T } | undefined;
}
