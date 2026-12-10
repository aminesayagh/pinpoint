import '@/lib/scan'; // before React: see the file
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/assets/tailwind.css';
import App from './App';
import { PANEL_PORT, setCaptureBusy } from '@/lib/store';

// A comment can't be open on the page yet: this window's mark, left by a panel that closed while
// one was, goes. Then the background is told when this panel closes, to clear it (captureBusy).
// The background sleeps after ~30 s idle and drops the connection: it is made again, which wakes
// it (ponytail: a wake-up every ~30 s while a panel is open; cheap, the background does nothing).
void browser.windows.getCurrent().then(({ id }) => {
  if (id === undefined) return;
  void setCaptureBusy(id, false).catch(() => {});
  let at = 0;
  const connect = () => {
    // Dropped right away (the background failed to start): wait a second, no tight loop.
    const wait = Date.now() - at < 1000 ? 1000 : 0;
    setTimeout(() => {
      at = Date.now();
      try {
        browser.runtime.connect({ name: PANEL_PORT + id }).onDisconnect.addListener(connect);
      } catch {
        // The extension was reloaded: this panel goes with it.
      }
    }, wait);
  };
  connect();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
