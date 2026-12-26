// A component's variations as its design board shows them: sections, rows, a code and a few words
// over each one, on the side panel's width (or `width`, in px). To hold beside the design.
import type { ReactNode } from 'react';

export type Shown = { code: string; label: string; view: ReactNode };
export type Section = { title: string; rows: Shown[][] };

export function Board({ sections, width = 360 }: { sections: Section[]; width?: number }) {
  return (
    <div className="flex flex-col gap-12 bg-background p-10 text-sm text-foreground">
      {sections.map((s) => (
        <section key={s.title} className="flex flex-col gap-6">
          <h2 className="text-xl font-medium">{s.title}</h2>
          {s.rows.map((row) => (
            <div
              key={row[0]!.code}
              className="grid items-stretch gap-8"
              style={{ gridTemplateColumns: `repeat(4, ${width}px)` }}
            >
              {row.map((v) => (
                <figure key={v.code} data-testid={v.code} className="flex flex-col gap-2">
                  <figcaption className="flex gap-1 text-xs">
                    <span className="font-semibold">{v.code}</span>
                    <span className="text-muted">{v.label}</span>
                  </figcaption>
                  <div className="flex-1 border border-border p-medium">{v.view}</div>
                </figure>
              ))}
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
