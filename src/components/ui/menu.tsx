/* The dropdown menu: a trigger (its first child, a button), then Dropdown.Popover > Dropdown.Menu
   > Dropdown.Item, with Dropdown.Section to group items under a Header. */
import {
  composeRenderProps,
  Menu,
  MenuItem,
  MenuSection,
  MenuTrigger,
  Popover,
  type MenuItemProps,
  type MenuProps,
  type MenuSectionProps,
  type PopoverProps,
} from 'react-aria-components';
import { tv } from 'tailwind-variants';
import { Ungrouped } from './button';

/** What floats over the page: menus, popovers, a combo box's list. */
export const floating = tv({
  base: [
    'origin-(--trigger-anchor-point) bg-overlay text-sm text-overlay-foreground shadow-overlay outline-none',
    'data-entering:animate-[ui-in_150ms_var(--ease-smooth)]',
    'data-exiting:pointer-events-none data-exiting:animate-[ui-out_100ms_var(--ease-smooth)]',
  ],
});

const popover = tv({
  extend: floating,
  base: [
    'scroll-py-1 overflow-y-auto overscroll-contain',
    'max-w-[min(100%,calc(100svw-2rem))] min-w-[min(calc(var(--spacing)*55),100%,calc(100svw-2rem))]',
    // Written with its variable: tailwind-merge doesn't know 'rounded-panel', a className couldn't change it.
    'rounded-(--pp-radius-panel)',
  ],
});

/** The menu's frame. Its `data-slot` lets a page frame grow to show it (CommentField's FLOATING). */
function DropdownPopover({ className, children, ...props }: PopoverProps) {
  return (
    <Popover
      data-slot="dropdown-popover"
      className={composeRenderProps(className, (className) => popover({ className }))}
      {...props}
    >
      {composeRenderProps(children, (children) => (
        <Ungrouped>{children}</Ungrouped>
      ))}
    </Popover>
  );
}

const menu = tv({ base: 'relative flex w-full flex-col gap-1 overflow-clip p-1 outline-none' });

function DropdownMenu<T extends object>({ className, ...props }: MenuProps<T>) {
  return (
    <Menu
      className={composeRenderProps(className, (className) => menu({ className }))}
      {...props}
    />
  );
}

const item = tv({
  base: [
    'relative flex min-h-9 w-full cursor-(--cursor-interactive) items-center justify-start gap-3 rounded-2xl px-2 py-1.5 outline-none',
    'press-area transition-transform duration-250 data-pressed:scale-98 data-hovered:bg-default data-focused:bg-default',
    'data-focus-visible:status-focused data-disabled:status-disabled',
    '[&>svg]:shrink-0 [&_[data-slot=label]]:pointer-events-none [&_[data-slot=label]]:min-w-0 [&_[data-slot=label]]:select-none',
  ],
  variants: {
    variant: { default: '', danger: 'text-danger [&_[data-slot=label]]:text-danger' },
  },
  defaultVariants: { variant: 'default' },
});

function DropdownItem<T extends object>({
  variant,
  className,
  ...props
}: MenuItemProps<T> & { variant?: 'default' | 'danger' }) {
  return (
    <MenuItem
      className={composeRenderProps(className, (className) => item({ variant, className }))}
      {...props}
    />
  );
}

const section = tv({ base: 'flex flex-col items-start gap-0' });

function DropdownSection<T extends object>({ className, ...props }: MenuSectionProps<T>) {
  return <MenuSection className={section({ className })} {...props} />;
}

export const Dropdown = Object.assign(MenuTrigger, {
  Popover: DropdownPopover,
  Menu: DropdownMenu,
  Item: DropdownItem,
  Section: DropdownSection,
});
