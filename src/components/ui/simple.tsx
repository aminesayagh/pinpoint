/* The small pieces: text around fields and sections, separators, the spinner, the card. */
import { i18n } from '#i18n';
import { LoaderCircle } from 'lucide-react';
import { useRef, type ComponentProps } from 'react';
import { mergeProps, useFocusRing, useHover, usePress } from 'react-aria';
import {
  Header as AriaHeader,
  Label as AriaLabel,
  Separator as AriaSeparator,
  Text,
  type LabelProps,
  type SeparatorProps,
} from 'react-aria-components';
import { tv } from 'tailwind-variants';

const label = tv({
  base: 'text-sm font-medium text-foreground in-data-disabled:opacity-50 in-data-invalid:text-danger',
});
export function Label({ className, ...props }: LabelProps) {
  return <AriaLabel data-slot="label" className={label({ className })} {...props} />;
}

const description = tv({ base: 'text-xs text-wrap wrap-break-word text-muted' });
/** A field's help text, under it. */
export function Description({ className, ...props }: ComponentProps<'span'>) {
  return <Text slot="description" className={description({ className })} {...props} />;
}

const header = tv({ base: 'w-full px-2 pt-1.5 pb-1 text-start text-xs font-medium text-muted' });
/** A section's title, in a menu or a list. */
export function Header({ className, ...props }: ComponentProps<'header'>) {
  return <AriaHeader className={header({ className })} {...props} />;
}

const separator = tv({
  base: 'shrink-0 rounded-sm bg-separator',
  variants: {
    orientation: {
      horizontal: 'h-px w-full',
      vertical: 'h-auto min-h-2 w-px self-stretch',
    },
  },
  defaultVariants: { orientation: 'horizontal' },
});
export function Separator({ className, orientation, ...props }: SeparatorProps) {
  return (
    <AriaSeparator
      orientation={orientation}
      className={separator({ orientation, className })}
      {...props}
    />
  );
}

const spinner = tv({
  base: 'pointer-events-none shrink-0 animate-spin-fast text-accent motion-reduce:animate-none',
  variants: { size: { sm: 'size-4', md: 'size-6', lg: 'size-8' } },
  defaultVariants: { size: 'md' },
});
export function Spinner({ size, className }: { size?: 'sm' | 'md' | 'lg'; className?: string }) {
  return (
    <LoaderCircle
      role="status"
      aria-label={i18n.t('ui.loading')}
      className={spinner({ size, className })}
    />
  );
}

const card = tv({
  base: 'relative flex flex-col gap-3 overflow-visible rounded-[min(32px,var(--radius-3xl))] bg-surface p-4 shadow-surface',
  variants: {
    pressable: {
      true: [
        'cursor-(--cursor-interactive) outline-none select-none transition-[transform,background-color] duration-100',
        'data-hovered:bg-surface-hover data-pressed:scale-99 data-focus-visible:status-focused',
      ],
    },
  },
});

/** A surface. With `onPress`, the whole card is a button: hover, press, keyboard focus. */
export function Card({
  onPress,
  className,
  ...props
}: ComponentProps<'div'> & { onPress?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const { pressProps, isPressed } = usePress({ onPress, isDisabled: !onPress, ref });
  const { hoverProps, isHovered } = useHover({ isDisabled: !onPress });
  const { focusProps, isFocusVisible } = useFocusRing();
  if (!onPress) return <div className={card({ className })} {...props} />;
  return (
    <div
      ref={ref}
      role="button"
      tabIndex={0}
      data-pressed={isPressed || undefined}
      data-hovered={isHovered || undefined}
      data-focus-visible={isFocusVisible || undefined}
      className={card({ pressable: true, className })}
      {...mergeProps(props, pressProps, hoverProps, focusProps)}
    />
  );
}
