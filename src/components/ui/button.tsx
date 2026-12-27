/* Buttons, toggle buttons, their groups and the toolbar. A group passes its size and variant to
   its buttons, and joins them: rounded only at the ends. */
import { createContext, use, type ReactNode } from 'react';
import {
  Button as AriaButton,
  composeRenderProps,
  Group,
  ToggleButton as AriaToggleButton,
  ToggleButtonGroup as AriaToggleButtonGroup,
  Toolbar as AriaToolbar,
  type ButtonProps as AriaButtonProps,
  type GroupProps,
  type ToggleButtonGroupProps as AriaToggleButtonGroupProps,
  type ToggleButtonProps as AriaToggleButtonProps,
  type ToolbarProps,
} from 'react-aria-components';
import { tv, type VariantProps } from 'tailwind-variants';

/** What buttons share: shape, size, icon sizes, focus, disabled, pressed. */
const shape = tv({
  base: [
    'relative isolate inline-flex w-fit origin-center transform-gpu items-center justify-center gap-2',
    'rounded-3xl text-sm font-medium whitespace-nowrap outline-none select-none',
    'transition-[transform,background-color,box-shadow] duration-100 motion-reduce:transition-none',
    'data-focus-visible:status-focused data-disabled:status-disabled data-pending:status-pending',
    'press-area data-pressed:scale-97',
    '[&_svg]:pointer-events-none [&_svg]:-mx-0.5 [&_svg]:shrink-0 [&_svg]:self-center',
  ],
  variants: {
    size: {
      sm: 'h-(--pp-size-button) px-3 data-pressed:scale-98 [&_svg]:size-4',
      md: 'h-9 px-4 [&_svg]:size-4',
      lg: 'h-10 px-4 text-base data-pressed:scale-96 [&_svg]:size-5',
    },
    isIconOnly: { true: 'p-0' },
    fullWidth: { true: 'w-full' },
    /** In a joined group: square inside, rounded at the ends, no shrink when pressed. */
    joined: {
      true: 'rounded-none first:rounded-s-3xl last:rounded-e-3xl data-pressed:scale-100 data-focus-visible:z-10',
    },
  },
  compoundVariants: [
    { isIconOnly: true, size: 'sm', class: 'w-(--pp-size-button)' },
    { isIconOnly: true, size: 'md', class: 'w-9' },
    { isIconOnly: true, size: 'lg', class: 'w-10' },
  ],
  defaultVariants: { size: 'md' },
});

const button = tv({
  extend: shape,
  variants: {
    variant: {
      primary:
        'bg-accent text-accent-foreground data-hovered:bg-accent-hover data-pressed:bg-accent-hover',
      secondary:
        'bg-default text-accent-soft-foreground data-hovered:bg-default-hover data-pressed:bg-default-hover',
      tertiary:
        'bg-default text-foreground data-hovered:bg-default-hover data-pressed:bg-default-hover',
      ghost: 'text-default-foreground data-hovered:bg-default data-pressed:bg-default',
      outline:
        'border border-border text-default-foreground data-hovered:bg-default/60 data-pressed:bg-default',
      danger:
        'bg-danger text-danger-foreground data-hovered:bg-danger-hover data-pressed:bg-danger-hover',
    },
  },
  defaultVariants: { variant: 'primary' },
});

type Look = {
  size?: 'sm' | 'md' | 'lg';
  variant?: VariantProps<typeof button>['variant'];
  isDisabled?: boolean;
  fullWidth?: boolean;
};

const GroupContext = createContext<Look & { joined?: boolean }>({});

export type ButtonProps = AriaButtonProps & Look & { isIconOnly?: boolean };

export function Button({
  size,
  variant,
  isIconOnly,
  fullWidth,
  isDisabled,
  className,
  ...props
}: ButtonProps) {
  const group = use(GroupContext);
  return (
    <AriaButton
      isDisabled={isDisabled ?? group.isDisabled}
      className={composeRenderProps(className, (className) =>
        button({
          size: size ?? group.size,
          variant: variant ?? group.variant,
          isIconOnly,
          fullWidth: fullWidth ?? group.fullWidth,
          joined: group.joined,
          className,
        }),
      )}
      {...props}
    />
  );
}

const row = tv({ base: 'inline-flex h-auto w-fit flex-row items-center justify-center gap-0' });
const toolbar = tv({ base: 'grid w-fit grid-flow-col items-center gap-2' });

const line = tv({
  base: 'pointer-events-none absolute -start-px top-1/4 h-1/2 w-px rounded-sm bg-current opacity-15',
});

/** Buttons side by side, joined; size, variant and disabled set here apply to each. */
function ButtonGroupRoot({
  size,
  variant,
  isDisabled,
  fullWidth,
  className,
  ...props
}: GroupProps & Look) {
  return (
    <GroupContext value={{ size, variant, isDisabled, fullWidth, joined: true }}>
      <Group
        isDisabled={isDisabled}
        className={composeRenderProps(className, (className) => row({ className }))}
        {...props}
      />
    </GroupContext>
  );
}

/** The thin line between two joined buttons: put it in the second one. */
function Separator({ className }: { className?: string }) {
  return <span aria-hidden className={line({ className })} />;
}

export const ButtonGroup = Object.assign(ButtonGroupRoot, { Separator });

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

/** The shape behind the chosen one of a group (a SelectionIndicator): it glides from one to the next. */
export const glide =
  'absolute inset-0 -z-10 rounded-full bg-(--chosen) in-data-hovered:bg-(--chosen-hover) transition-[translate,width,height] duration-300 ease-out-quint motion-reduce:transition-none';

const toggle = tv({
  extend: shape,
  // Chosen: the soft accent, whatever the variant.
  base: 'data-selected:bg-accent-soft data-selected:text-accent-soft-foreground data-selected:data-hovered:bg-accent-soft-hover data-selected:data-pressed:bg-accent-soft-hover',
  variants: {
    variant: {
      default:
        'bg-default text-foreground data-hovered:bg-default-hover data-pressed:bg-default-hover',
      ghost: 'text-default-foreground data-hovered:bg-default data-pressed:bg-default',
    },
  },
  defaultVariants: { variant: 'default' },
});

type ToggleLook = {
  size?: 'sm' | 'md' | 'lg';
  variant?: 'default' | 'ghost';
  isIconOnly?: boolean;
};

const ToggleGroupContext = createContext<{ size?: ToggleLook['size']; joined?: boolean }>({});

/**
 * Outside any group: what floats (a popover, a menu) is rendered elsewhere in the page, but React
 * context still reaches it, so a popover opened from a joined group would join its own buttons.
 */
export function Ungrouped({ children }: { children: ReactNode }) {
  return (
    <GroupContext value={{}}>
      <ToggleGroupContext value={{}}>{children}</ToggleGroupContext>
    </GroupContext>
  );
}

export function ToggleButton({
  size,
  variant,
  isIconOnly,
  className,
  ...props
}: AriaToggleButtonProps & ToggleLook) {
  const group = use(ToggleGroupContext);
  return (
    <AriaToggleButton
      className={composeRenderProps(className, (className) =>
        toggle({ size: size ?? group.size, variant, isIconOnly, joined: group.joined, className }),
      )}
      {...props}
    />
  );
}

/** Toggle buttons that choose together. Joined unless `isDetached`. */
export function ToggleButtonGroup({
  size,
  isDetached,
  className,
  ...props
}: AriaToggleButtonGroupProps & { size?: ToggleLook['size']; isDetached?: boolean }) {
  return (
    <ToggleGroupContext value={{ size, joined: !isDetached }}>
      <AriaToggleButtonGroup
        className={composeRenderProps(className, (className) => row({ className }))}
        {...props}
      />
    </ToggleGroupContext>
  );
}

/** A row of tools, reached with the arrow keys. */
export function Toolbar({ className, ...props }: ToolbarProps) {
  return (
    <AriaToolbar
      className={composeRenderProps(className, (className) => toolbar({ className }))}
      {...props}
    />
  );
}
