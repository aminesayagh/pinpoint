import type { ReactNode } from 'react';

/** The invented shop as a whole page, for what the page script draws over it: its parts by test id. */
export const Shop = ({ children }: { children?: ReactNode }) => (
  <div className="-m-4 min-h-screen bg-white px-10 pt-8 text-sm text-neutral-900">
    <h1 className="text-3xl font-bold">Autumn collection</h1>
    <p className="mt-1">New arrivals, in stores and online from Monday.</p>
    <div className="mt-6 flex w-fit gap-2 font-semibold" data-testid="products">
      {['Boots', 'Coat', 'Bag', 'Scarf'].map((name, n) => (
        <div key={name} data-testid={name} className="flex w-32 flex-col gap-2 p-2">
          <span
            className="pointer-events-none h-28 rounded-lg"
            style={{ background: `oklch(0.7 0.17 ${70 + n * 90})` }}
          />
          <span className="pointer-events-none">{name} · 45 €</span>
        </div>
      ))}
    </div>
    <span
      data-testid="Sale"
      className="absolute top-8 right-6 rounded-lg bg-neutral-100 px-6 py-3 font-semibold"
    >
      Sale
    </span>
    {children}
  </div>
);
