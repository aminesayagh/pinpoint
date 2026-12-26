// What the bars on the reviewed page share (design: Toolkit, glass): pieces of glass, buttons that
// answer the mouse, and where a tooltip goes.
import { tv } from '@/components/ui';

/** The visited page behind a bar: the glass is dark on a dark one. */
export type Ground = 'light' | 'dark';

/** From the button to its tooltip: past the bar's own padding and border. */
const TIP_OFFSET = 9;

/**
 * Each button answers the mouse: its icon grows a little on hover, and it springs back from a press. Only the
 * press springs: a color or an icon that overshoots looks like a second animation.
 * Its own size never changes, so nothing moves around it.
 */
export const lively = [
  'rounded-full transition-[scale,background-color,color] duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1),ease-out,ease-out]',
  'data-pressed:scale-92 motion-reduce:data-pressed:scale-100',
  '[&_svg]:transition-[scale] [&_svg]:duration-200 [&_svg]:ease-out',
  'motion-safe:data-hovered:[&_svg]:scale-110',
];
export const press = tv({ base: lively });
/** The bar, what opens from it and its messages; on the other side when the bar is at the top. */
export const box = tv({
  base: 'relative flex w-max items-center gap-2 text-sm',
  variants: { up: { true: 'flex-col', false: 'flex-col-reverse' } },
});
/** A piece of glass, each on its own: a group of buttons, the menu, a message, a tooltip. */
export const glass = tv({
  base: 'glass',
  variants: {
    page: { light: '', dark: 'glass-dark' },
    is: {
      buttons: 'flex h-10 items-center gap-0.5 rounded-full p-0.75',
      menu: 'glass-thick w-48 self-end rounded-[20px] p-0.75',
      words: 'glass-thick max-w-96 wrap-break-word rounded-[18px] px-3 py-2',
      tip: 'glass-thick rounded-full px-3 py-1.5',
    },
  },
});
/** The one blue button, at the end: as high as the glass. */
export const main = tv({ base: [lively, 'h-10 px-4 shadow-[0_6px_28px_oklch(0_0_0/0.14)]'] });

/** A tooltip's side, gap and look. */
export const tipOn = (page: Ground, up: boolean) => ({
  placement: up ? ('top' as const) : ('bottom' as const),
  offset: TIP_OFFSET,
  className: glass({ page, is: 'tip' }),
});
