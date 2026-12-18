/* Lists, the popover, and the fields: text, search, checkbox, combo box. Same parts as HeroUI's
   (ComboBox.InputGroup, SearchField.Group…), so the screens use them unchanged. */
import { Check, ChevronDown, Search, X } from 'lucide-react';
import type { ComponentProps } from 'react';
import {
  Button as AriaButton,
  Checkbox as AriaCheckbox,
  ComboBox as AriaComboBox,
  composeRenderProps,
  Dialog,
  DialogTrigger,
  Group,
  Input as AriaInput,
  ListBox as AriaListBox,
  ListBoxItem,
  ListBoxSection,
  Popover as AriaPopover,
  SearchField as AriaSearchField,
  TextField as AriaTextField,
  type ButtonProps,
  type CheckboxProps,
  type ComboBoxProps,
  type DialogProps,
  type GroupProps,
  type InputProps,
  type ListBoxItemProps,
  type ListBoxProps,
  type ListBoxSectionProps,
  type PopoverProps,
  type SearchFieldProps,
  type TextFieldProps,
} from 'react-aria-components';
import { cn, tv } from 'tailwind-variants';
import { Ungrouped } from './button';
import { floating } from './menu';

/* ---------- ListBox ---------- */

const list = tv({ base: 'relative w-full overflow-clip p-1 outline-none [&>*+*]:mt-1' });

function ListBoxRoot<T extends object>({ className, ...props }: ListBoxProps<T>) {
  return (
    <AriaListBox
      className={composeRenderProps(className, (className) => list({ className }))}
      {...props}
    />
  );
}

const row = tv({
  base: [
    'relative flex min-h-9 w-full cursor-(--cursor-interactive) items-center justify-start gap-3 rounded-2xl px-2 py-1.5 outline-none',
    'transition-transform duration-250 data-pressed:scale-98 data-hovered:bg-default data-focused:bg-default',
    'data-focus-visible:status-focused data-disabled:status-disabled',
    '[&>svg]:shrink-0 has-[[data-slot=item-indicator]]:pe-7',
  ],
});

function Item<T extends object>({ className, ...props }: ListBoxItemProps<T>) {
  return (
    <ListBoxItem
      className={composeRenderProps(className, (className) => row({ className }))}
      {...props}
    />
  );
}

function Section<T extends object>({ className, ...props }: ListBoxSectionProps<T>) {
  return <ListBoxSection className={cn('flex flex-col items-start gap-0', className)} {...props} />;
}

/** A check at the row's end, seen when the row is chosen. */
function ItemIndicator() {
  return (
    <span
      data-slot="item-indicator"
      aria-hidden
      className="invisible absolute end-2 top-1/2 flex size-4 -translate-y-1/2 items-center justify-center text-default-foreground in-data-selected:visible"
    >
      <Check className="size-3" strokeWidth={3} />
    </span>
  );
}

export const ListBox = Object.assign(ListBoxRoot, { Item, Section, ItemIndicator });

/* ---------- Popover ---------- */

const panel = tv({
  extend: floating,
  base: 'rounded-[min(32px,var(--radius-3xl))]',
});

function PopoverContent({ className, children, ...props }: PopoverProps) {
  return (
    <AriaPopover
      className={composeRenderProps(className, (className) => panel({ className }))}
      {...props}
    >
      {composeRenderProps(children, (children) => (
        <Ungrouped>{children}</Ungrouped>
      ))}
    </AriaPopover>
  );
}

function PopoverDialog({ className, ...props }: DialogProps) {
  return <Dialog className={cn('p-4 outline-none', className)} {...props} />;
}

/** A panel that opens from its trigger (the first child): Popover.Content > Popover.Dialog. */
export const Popover = Object.assign(DialogTrigger, {
  Content: PopoverContent,
  Dialog: PopoverDialog,
});

/* ---------- Input, TextField ---------- */

/** A field's frame: borders, hover, focus ring, invalid and disabled states. */
const frame = tv({
  base: [
    'rounded-field border border-field-border bg-field text-field-foreground shadow-field outline-none',
    '[border-width:var(--border-width-field)]',
    'data-disabled:status-disabled',
  ],
});

const input = tv({
  extend: frame,
  base: [
    'px-3 py-2 text-base placeholder:text-field-placeholder sm:text-sm',
    'data-hovered:not-data-focused:border-field-border-hover data-hovered:not-data-focused:bg-field-hover',
    'data-focused:border-field-border-focus data-focused:bg-field-focus data-focused:status-focused-field',
    'data-invalid:bg-field-focus data-invalid:status-invalid-field',
  ],
});

export function Input({ className, ...props }: InputProps) {
  return (
    <AriaInput
      data-slot="input"
      className={composeRenderProps(className, (className) => input({ className }))}
      {...props}
    />
  );
}

const field = tv({
  base: 'flex flex-col gap-1 data-invalid:[&_[slot=description]]:hidden',
  variants: { fullWidth: { true: 'w-full [&_[data-slot=input]]:w-full' } },
});

/** Label, Input and Description, tied together. */
export function TextField({
  fullWidth,
  className,
  ...props
}: TextFieldProps & { fullWidth?: boolean }) {
  return (
    <AriaTextField
      className={composeRenderProps(className, (className) => field({ fullWidth, className }))}
      {...props}
    />
  );
}

/* ---------- SearchField ---------- */

function SearchFieldRoot({
  fullWidth,
  className,
  ...props
}: SearchFieldProps & { fullWidth?: boolean }) {
  return (
    <AriaSearchField
      className={composeRenderProps(className, (className) => field({ fullWidth, className }))}
      {...props}
    />
  );
}

const searchGroup = tv({
  extend: frame,
  base: [
    'relative inline-flex h-9 items-center overflow-hidden text-sm',
    'data-hovered:not-data-focus-within:border-field-border-hover data-hovered:not-data-focus-within:bg-field-hover',
    'data-focus-within:status-focused-field',
  ],
});

function SearchGroup({ className, ...props }: GroupProps) {
  return (
    <Group
      className={composeRenderProps(className, (className) => searchGroup({ className }))}
      {...props}
    />
  );
}

function SearchIcon() {
  return (
    <Search
      aria-hidden
      className="pointer-events-none ms-3 size-4 shrink-0 text-field-placeholder"
    />
  );
}

function SearchInput({ className, ...props }: InputProps) {
  return (
    <AriaInput
      data-slot="input"
      className={composeRenderProps(className, (className) =>
        cn(
          'min-w-0 flex-1 rounded-none border-0 bg-transparent px-3 py-2 text-base shadow-none outline-none',
          'placeholder:text-field-placeholder sm:text-sm [&::-webkit-search-cancel-button]:hidden',
          className,
        ),
      )}
      {...props}
    />
  );
}

/** Empties the field; hidden while it's empty. Its name comes from React Aria, translated. */
function ClearButton(props: ButtonProps) {
  return (
    <AriaButton
      className="me-2 flex size-5 shrink-0 items-center justify-center rounded-full text-muted outline-none data-focus-visible:status-focused data-hovered:bg-default in-data-empty:pointer-events-none in-data-empty:opacity-0"
      {...props}
    >
      <X className="size-3" />
    </AriaButton>
  );
}

export const SearchField = Object.assign(SearchFieldRoot, {
  Group: SearchGroup,
  SearchIcon,
  Input: SearchInput,
  ClearButton,
});

/* ---------- Checkbox ---------- */

const box = tv({
  base: [
    'flex cursor-(--cursor-interactive) flex-col items-start gap-1 outline-none select-none',
    'data-disabled:status-disabled',
  ],
});

/** Checkbox > Checkbox.Content > Checkbox.Control > Checkbox.Indicator. Filled with --accent. */
function CheckboxRoot({ className, ...props }: CheckboxProps) {
  return (
    <AriaCheckbox
      className={composeRenderProps(className, (className) => box({ className }))}
      {...props}
    />
  );
}

function Content({ className, ...props }: ComponentProps<'span'>) {
  return <span className={cn('flex items-center gap-3', className)} {...props} />;
}

function Control({ className, ...props }: ComponentProps<'span'>) {
  return (
    <span
      className={cn(
        'relative inline-flex size-4 shrink-0 items-center justify-center overflow-hidden rounded-md',
        'border border-field-border bg-field shadow-field [border-width:var(--border-width-field)]',
        'transition-colors in-data-hovered:border-field-border-hover in-data-focus-visible:status-focused',
        'in-data-selected:border-transparent in-data-selected:bg-accent in-data-selected:text-accent-foreground',
        className,
      )}
      {...props}
    />
  );
}

function Indicator() {
  return (
    <Check
      aria-hidden
      strokeWidth={3}
      className="size-2.5 opacity-0 transition-opacity in-data-selected:opacity-100"
    />
  );
}

export const Checkbox = Object.assign(CheckboxRoot, { Content, Control, Indicator });

/* ---------- ComboBox ---------- */

/** Opens its list on focus, as HeroUI's did (React Aria waits for typing by default). */
function ComboBoxRoot<T extends object>({
  menuTrigger = 'focus',
  className,
  ...props
}: ComboBoxProps<T>) {
  return (
    <AriaComboBox
      menuTrigger={menuTrigger}
      className={composeRenderProps(className, (className) =>
        cn(
          'flex flex-col gap-1 data-invalid:[&_[slot=description]]:hidden',
          '[&_[data-slot=label]]:w-fit',
          className,
        ),
      )}
      {...props}
    />
  );
}

/** The input and its trigger; the input leaves room for the chevron. */
function InputGroup({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        'relative isolate inline-flex items-center [&_[data-slot=input]]:min-w-0 [&_[data-slot=input]]:flex-1 [&_[data-slot=input]]:pe-7',
        className,
      )}
      {...props}
    />
  );
}

function Trigger(props: ButtonProps) {
  return (
    <AriaButton
      className="group absolute end-0 top-1/2 flex h-full -translate-y-1/2 cursor-pointer items-center justify-center pe-2 text-field-placeholder outline-none data-disabled:opacity-50 data-focus-visible:rounded data-focus-visible:ring-2 data-focus-visible:ring-focus data-hovered:text-field-foreground data-pressed:opacity-70"
      {...props}
    >
      <ChevronDown className="size-4 transition-transform duration-150 in-data-open:rotate-180" />
    </AriaButton>
  );
}

const comboPopover = tv({
  extend: floating,
  base: 'flex min-w-(--trigger-width) flex-col overflow-hidden rounded-[min(32px,var(--radius-2xl))] p-0',
});

function ComboPopover({ className, children, ...props }: PopoverProps) {
  return (
    <AriaPopover
      className={composeRenderProps(className, (className) => comboPopover({ className }))}
      {...props}
    >
      {composeRenderProps(children, (children) => (
        <Ungrouped>{children}</Ungrouped>
      ))}
    </AriaPopover>
  );
}

export const ComboBox = Object.assign(ComboBoxRoot, {
  InputGroup,
  Trigger,
  Popover: ComboPopover,
});
