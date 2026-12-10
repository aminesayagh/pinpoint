import '@/lib/scan'; // before React: see the file
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/assets/tailwind.css';
import App from './App';
import { PANEL_PORT, setCaptureBusy } from '@/lib/store';

// A comment can't be open on the page yet: this window's mark, left by a panel that closed while
// one was, goes. Then the background is told when this panel closes, to clear it (captureBusy).
// The background may sleep and drop the connection: it is made again, which wakes it.
void browser.windows.getCurrent().then(({ id }) => {
  if (id === undefined) return;
  void setCaptureBusy(id, false);
  const connect = () =>
    browser.runtime.connect({ name: PANEL_PORT + id }).onDisconnect.addListener(connect);
  connect();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
