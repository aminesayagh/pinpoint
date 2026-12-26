import { Button, Focusable, Tooltip } from '@/components/ui';
import { Show } from './Show';
import type { ComponentProps, DOMAttributes, ReactElement } from 'react';

type Placement = ComponentProps<typeof Tooltip.Content>['placement'];

/**
 * The name of an icon, shown on hover and focus after 300 ms. `plain`: the child is a plain
 * <button> (not our Button), which needs a wrapper to receive the tooltip's events.
 */
export function Hint({
  label,
  plain,
  placement,
  offset,
  shortcut,
  className,
  children,
}: {
  label: string;
  /** A keyboard shortcut, or a screen's size, after the label, lighter: the name reads first. */
  shortcut?: string;
  plain?: boolean;
  placement?: Placement;
  /** Gap to the trigger, in px (3 by default). */
  offset?: number;
  /** The tooltip's own look, for one that floats on the visited page. */
  className?: string;
  children: ReactElement;
}) {
  return (
    <Tooltip delay={300}>
      {plain ? (
        <Focusable>{children as ReactElement<DOMAttributes<HTMLButtonElement>, string>}</Focusable>
      ) : (
        children
      )}
      <Tooltip.Content placement={placement} offset={offset} className={className}>
        {label}
        {/* Lighter on an inner span: Show animates its own opacity. */}
        <Show when={shortcut} as="span">
          <span className="text-muted">{` · ${shortcut}`}</span>
        </Show>
      </Tooltip.Content>
    </Tooltip>
  );
}

/** An icon-only button: `label` is both its tooltip and its name for screen readers. */
export function IconButton({
  label,
  placement,
  ...props
}: Omit<ComponentProps<typeof Button>, 'isIconOnly'> & { label: string; placement?: Placement }) {
  return (
    <Hint label={label} placement={placement}>
      <Button isIconOnly size="sm" variant="ghost" aria-label={label} {...props} />
    </Hint>
  );
}
