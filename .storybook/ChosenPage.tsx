import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { tv } from '@/components/ui';

const page = tv({
  base: 'relative overflow-hidden rounded-field bg-white px-6 pt-5 text-sm text-neutral-900',
  variants: {
    height: { box: 'h-93', card: 'h-115', tall: 'h-125' },
  },
});

/**
 * The invented shop, dim around the part she chose (pins.ts and composer.ts draw it on a real
 * page), its pin, and what opened beside it. `gone`: that part left the page, and what opened
 * sits above the toolkit's place.
 */
export function ChosenPage({
  height,
  pin = 4,
  onPin,
  gone,
  children,
}: {
  height: 'box' | 'card' | 'tall';
  /** Its number, or the × that closes the open card. */
  pin?: number | 'close';
  onPin?: () => void;
  /** The toolkit, when the part is gone. */
  gone?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={page({ height })}>
      <span className="block text-3xl font-bold">Autumn collection</span>
      <span className="mt-1 block">New arrivals, in stores and online from Monday.</span>
      <div className="mt-4 flex gap-2 font-semibold">
        {['Boots', 'Coat', 'Bag', 'Scarf'].map((name, n) => (
          <span
            key={name}
            className="flex w-28 flex-none flex-col gap-2"
            style={{ visibility: gone && n === 0 ? 'hidden' : undefined }}
          >
            <span
              className="h-28 rounded-lg"
              style={{ background: `oklch(0.7 0.17 ${70 + n * 90})` }}
            />
            {name} · 45 €
          </span>
        ))}
      </div>
      {gone ? (
        <div className="absolute inset-x-0 bottom-6 flex flex-col items-center gap-3">
          <div className="w-82">{children}</div>
          {gone}
        </div>
      ) : (
        <>
          <div
            className="absolute top-[90px] left-4 h-[158px] w-32 rounded-(--pp-radius-mark) border-2 border-accent"
            style={{ boxShadow: '0 0 0 100vmax var(--pp-color-veil)' }}
          />
          <button
            type="button"
            onClick={onPin}
            aria-label="Comment 4"
            className="absolute top-[74px] left-32 grid size-8 place-items-center rounded-full border-2 border-white bg-accent font-semibold text-accent-foreground hover:bg-accent-hover"
          >
            {pin === 'close' ? <X size={16} /> : pin}
          </button>
          <div className="absolute top-[90px] left-43 w-82">{children}</div>
        </>
      )}
    </div>
  );
}
