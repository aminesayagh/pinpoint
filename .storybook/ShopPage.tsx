import type { ReactNode } from 'react';
import { tv } from '@/components/ui';

const ground = tv({
  base: 'relative isolate flex h-65 justify-center overflow-hidden rounded-field border border-border py-6',
  variants: {
    up: { true: 'items-end', false: 'items-start' },
    page: { light: 'bg-white text-neutral-900', dark: 'bg-neutral-950 text-white' },
  },
});
/** An invented shop, so that a bar's glass has something behind it: white, or dark. */
export function ShopPage({
  page,
  up,
  cursor,
  children,
}: {
  page: 'light' | 'dark';
  up: boolean;
  /** Over the page, while a comment tool is on. */
  cursor?: string;
  children: ReactNode;
}) {
  return (
    <div className={ground({ page, up })} style={{ cursor }}>
      <div aria-hidden className="absolute inset-0 -z-10 flex flex-col px-6 pt-5 text-sm">
        <span className="text-3xl font-bold">Autumn collection</span>
        <span className="mt-1">New arrivals, in stores and online from Monday.</span>
        <div className="mt-4 grid grid-cols-4 gap-2 font-semibold">
          {['Scarf', 'Coat', 'Bag', 'Boots'].map((name, n) => (
            <span key={name} className="flex flex-col gap-2">
              <span
                className="h-28 rounded-lg"
                style={{ background: `oklch(0.68 0.18 ${70 + n * 90})` }}
              />
              {name} · 45 €
            </span>
          ))}
        </div>
      </div>
      <div className="cursor-default">{children}</div>
    </div>
  );
}
