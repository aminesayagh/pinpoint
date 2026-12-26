import {
  composeRenderProps,
  Tooltip as AriaTooltip,
  TooltipTrigger,
  type TooltipProps,
  type TooltipTriggerComponentProps,
} from 'react-aria-components';
import { tv } from 'tailwind-variants';

const content = tv({
  base: [
    'w-max max-w-xs origin-(--trigger-anchor-point) rounded-xl bg-overlay p-2 text-xs wrap-break-word',
    'text-overlay-foreground shadow-overlay',
    'data-entering:animate-[ui-in_150ms_var(--ease-smooth)]',
    'data-exiting:pointer-events-none data-exiting:animate-[ui-out_100ms_var(--ease-smooth)]',
  ],
});

/** Shows after `delay` ms of hover or focus (1.5 s by default), hides 0.5 s after leaving. */
function Root({ delay = 1500, closeDelay = 500, ...props }: TooltipTriggerComponentProps) {
  return <TooltipTrigger delay={delay} closeDelay={closeDelay} {...props} />;
}

/** The tooltip itself, `offset` px from its trigger (3 by default). */
function Content({ offset = 3, className, ...props }: TooltipProps) {
  return (
    <AriaTooltip
      offset={offset}
      className={composeRenderProps(className, (className) => content({ className }))}
      {...props}
    />
  );
}

export const Tooltip = Object.assign(Root, { Content });
