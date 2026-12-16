import { Button, Focusable, Tooltip } from '@heroui/react';
import type { ComponentProps, DOMAttributes, ReactElement } from 'react';

type Placement = ComponentProps<typeof Tooltip.Content>['placement'];

/**
 * The name of an icon, shown on hover and focus after 300 ms. `plain`: the child is a plain
 * <button> (not HeroUI's), which needs a wrapper to receive the tooltip's events.
 */
export function Hint({
  label,
  plain,
  placement,
  offset,
  children,
}: {
  label: string;
  plain?: boolean;
  placement?: Placement;
  /** Gap to the trigger, in px (HeroUI's 3 by default). */
  offset?: number;
  children: ReactElement;
}) {
  return (
    <Tooltip delay={300}>
      {plain ? (
        <Focusable>{children as ReactElement<DOMAttributes<HTMLButtonElement>, string>}</Focusable>
      ) : (
        children
      )}
      <Tooltip.Content placement={placement} offset={offset}>
        {label}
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
