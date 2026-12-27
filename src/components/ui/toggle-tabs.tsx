/* Toggle tabs (design: Toggle tabs, TT01 to TT07): one capsule, one choice in it. The toolkit's screen
   sizes, without the glass. */
import type { LucideIcon } from 'lucide-react';
import { SelectionIndicator } from 'react-aria-components';
import { tv } from 'tailwind-variants';
import { glide, lively, ToggleButton, ToggleButtonGroup } from './button';
import { Tooltip } from './tooltip';

export type ToggleTab<Id extends string> = {
  id: Id;
  label: string;
  /** Drawn instead of the label, which becomes its tooltip. */
  icon?: LucideIcon;
  /** Beside the icon, when there are any. */
  count?: number;
};

const capsule = [
  'gap-0.5 rounded-full bg-default p-tiny [--ring-offset-width:0px]',
  '[--chosen:color-mix(in_oklab,var(--foreground)_10%,transparent)] [--chosen-hover:var(--chosen)]',
];
const tab = tv({
  base: [
    lively,
    'h-6 px-small text-xs text-muted data-hovered:bg-foreground/5 data-hovered:text-foreground data-pressed:bg-foreground/5',
    // The pill behind it is the gliding one.
    'data-selected:bg-transparent data-selected:text-foreground data-selected:data-hovered:bg-transparent data-selected:data-pressed:bg-transparent',
  ],
  variants: { alone: { true: 'w-6 p-0' }, count: { true: 'gap-tiny [&_svg]:mx-0' } },
});

export function ToggleTabs<Id extends string>({
  label,
  tabs,
  value,
  onChange,
}: {
  /** What is chosen here, for screen readers. */
  label: string;
  tabs: readonly ToggleTab<Id>[];
  value: Id;
  onChange: (id: Id) => void;
}) {
  return (
    <ToggleButtonGroup
      aria-label={label}
      isDetached
      size="sm"
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[value]}
      onSelectionChange={([id]) => onChange(id as Id)}
      className={capsule.join(' ')}
    >
      {tabs.map(({ id, label, icon: Icon, count = 0 }) => {
        const counted = !!Icon && count > 0;
        const button = (
          <ToggleButton
            key={id}
            id={id}
            variant="ghost"
            isIconOnly={!!Icon && !counted}
            aria-label={counted ? `${label}, ${count}` : Icon && label}
            className={tab({ alone: !!Icon && !counted, count: counted })}
          >
            <SelectionIndicator className={glide} />
            {Icon ? <Icon /> : label}
            {counted && <span className="tabular-nums">{count}</span>}
          </ToggleButton>
        );
        if (!Icon) return button;
        return (
          <Tooltip key={id} delay={300}>
            {button}
            <Tooltip.Content>{label}</Tooltip.Content>
          </Tooltip>
        );
      })}
    </ToggleButtonGroup>
  );
}
