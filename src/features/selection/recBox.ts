import { pageVariables } from './pageStyle';
// The box being recorded (MAS-239), outlined on the page: a red ring just outside it, so it isn't
// in the video, which is cut exactly to the box. Esc throws the recording away. The recording
// itself runs in the side panel (boxRecorder.ts).
export function createRecBox(discard: () => void) {
  let layer: HTMLElement | undefined;
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    discard();
  };
  return {
    show(rect: { x: number; y: number; width: number; height: number }) {
      this.hide();
      layer = document.createElement('pinpoint-rec-box');
      layer.setAttribute('popover', 'manual');
      layer.style.cssText =
        `position:fixed;inset:auto;margin:0;padding:0;background:transparent;pointer-events:none;` +
        `left:${rect.x - 3}px;top:${rect.y - 3}px;width:${rect.width + 6}px;` +
        `height:${rect.height + 6}px;box-sizing:border-box;z-index:2147483644;`;
      // Its ring in a shadow root, as the other layers: the design's red, untouched by the page.
      const root = layer.attachShadow({ mode: 'closed' });
      const style = document.createElement('style');
      style.textContent = `${pageVariables}
        div { position: absolute; inset: 0; box-sizing: border-box;
              border: 2px dashed var(--pp-color-danger); border-radius: var(--pp-x-radius-hint); }`;
      root.append(style, document.createElement('div'));
      const modal = [...document.querySelectorAll(':modal')].at(-1);
      (modal ?? document.documentElement).append(layer);
      layer.showPopover?.();
      window.addEventListener('keydown', onKey, true);
    },
    hide() {
      layer?.remove();
      layer = undefined;
      window.removeEventListener('keydown', onKey, true);
    },
  };
}
