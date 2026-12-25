// "Design / Variables": every design variable with its name, its value and what it looks like,
// read from the theme's files themselves (never typed again here), then the values the design
// doesn't define yet. The user reviews this page against design/pinpoint.figcraft.
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactNode } from 'react';
import { expect, waitFor } from 'storybook/test';
import tokens from './tokens.css?inline';
import styles from './styles.css?inline';
import undecided from './undecided.css?inline';

type Variable = { name: string; value: string };

/** The `--pp-…` declarations of a theme file, in its order. */
const read = (css: string): Variable[] =>
  [...css.matchAll(/(--pp-[a-z0-9-]+):\s*([^;]+);/g)].map(([, name, value]) => ({
    name: name!,
    value: value!.replace(/\s+/g, ' ').trim(),
  }));

const design = [...read(tokens), ...read(styles)];
const others = read(undecided);
const of = (prefix: string) => design.filter((v) => v.name.startsWith(prefix));

const mono = 'font-mono text-xs';

/** Its name, then its value. */
function Label({ v }: { v: Variable }) {
  return (
    <div className="flex min-w-0 flex-col">
      <code className={`${mono} font-semibold`}>{v.name}</code>
      <code className={`${mono} break-all text-muted`}>{v.value}</code>
    </div>
  );
}

/** A color as the light theme and as the dark theme give it. */
function Swatch({ name, scheme }: { name: string; scheme: 'light' | 'dark' }) {
  return (
    <span
      data-swatch={`${name}:${scheme}`}
      title={scheme}
      className="block size-10 flex-none rounded-lg border border-border"
      style={{ colorScheme: scheme, background: `var(${name})` }}
    />
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-base font-semibold">{title}</h2>
      {children}
    </section>
  );
}

const isColor = (v: Variable) => /color|veil/.test(v.name);

function Variables() {
  return (
    <div className="flex max-w-[960px] flex-col gap-8 p-6 text-sm text-foreground">
      <p className="text-muted">
        Read from tokens.css and styles.css (src/components/ui/theme): changing a value there
        changes it everywhere. Each color shows its light value, then its dark one.
      </p>
      <Section title="Colors">
        <div className="grid grid-cols-2 gap-3">
          {of('--pp-color-').map((v) => (
            <div key={v.name} className="flex items-center gap-3">
              <Swatch name={v.name} scheme="light" />
              <Swatch name={v.name} scheme="dark" />
              <Label v={v} />
            </div>
          ))}
        </div>
      </Section>
      <Section title="Text sizes">
        {of('--pp-text-').map((v) => (
          <div key={v.name} className="flex items-baseline gap-4">
            <span style={{ fontSize: `var(${v.name})` }} className="w-64 flex-none">
              The size list hides the last sizes
            </span>
            <Label v={v} />
          </div>
        ))}
      </Section>
      <Section title="Spaces">
        {of('--pp-space-').map((v) => (
          <div key={v.name} className="flex items-center gap-4">
            <span className="w-16 flex-none">
              <span className="block h-4 bg-accent" style={{ width: `var(${v.name})` }} />
            </span>
            <Label v={v} />
          </div>
        ))}
      </Section>
      <Section title="Radii">
        <div className="flex flex-wrap gap-6">
          {of('--pp-radius-').map((v) => (
            <div key={v.name} className="flex items-center gap-3">
              <span
                className="block size-16 border border-border bg-surface"
                style={{ borderRadius: `var(${v.name})` }}
              />
              <Label v={v} />
            </div>
          ))}
        </div>
      </Section>
      <Section title="Shadows">
        <div className="grid grid-cols-2 gap-6">
          {of('--pp-shadow-').map((v) => (
            <div key={v.name} className="flex items-center gap-4">
              <span
                className="block size-16 flex-none rounded-card bg-surface"
                style={{ boxShadow: `var(${v.name})` }}
              />
              <Label v={v} />
            </div>
          ))}
        </div>
      </Section>
      <Section title="Font">
        {of('--pp-font').map((v) => (
          <div key={v.name} className="flex flex-col gap-2">
            <span style={{ fontFamily: `var(${v.name})` }} className="text-base">
              Meriam · The delivery fee appears only on the last step. 0123456789
            </span>
            <Label v={v} />
          </div>
        ))}
      </Section>
      <Section title="Outside the design (undecided.css): waiting for a decision">
        <div className="grid grid-cols-2 gap-3">
          {others.map((v) => (
            <div key={v.name} className="flex items-center gap-3">
              {isColor(v) ? (
                <>
                  <Swatch name={v.name} scheme="light" />
                  <Swatch name={v.name} scheme="dark" />
                </>
              ) : null}
              <Label v={v} />
            </div>
          ))}
        </div>
      </Section>
      {/* Checked by the test: Tailwind's faded colors (color-mix) still read light-dark(). */}
      <span data-faded className="block size-1 bg-default/40" />
    </div>
  );
}

const meta = {
  title: 'Design/Variables',
  component: Variables,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof Variables>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The oklch() colors a variable gives: its light one, then its dark one (the same if only one). */
const colors = (v: Variable) => v.value.match(/oklch\([^)]*\)/g) ?? [];

export const AllVariables: Story = {
  play: async ({ canvasElement }) => {
    const bg = (name: string, scheme: string) =>
      getComputedStyle(canvasElement.querySelector(`[data-swatch="${name}:${scheme}"]`)!)
        .backgroundColor;
    /** A color as the browser writes it. */
    const computed = (color: string) => {
      const el = canvasElement.appendChild(document.createElement('span'));
      el.style.backgroundColor = color;
      const value = getComputedStyle(el).backgroundColor;
      el.remove();
      return value;
    };
    // Every design color shows its own light value and its own dark value.
    await waitFor(() => expect(canvasElement.querySelector('[data-swatch]')).not.toBeNull());
    for (const v of of('--pp-color-')) {
      await expect(bg(v.name, 'light')).toBe(computed(colors(v)[0]!));
      await expect(bg(v.name, 'dark')).toBe(computed(colors(v).at(-1)!));
    }
    const faded = getComputedStyle(canvasElement.querySelector('[data-faded]')!).backgroundColor;
    await expect(faded).not.toBe('rgba(0, 0, 0, 0)');
    // The theme reads the file: Tailwind's text-sm is the design's body size.
    const probe = Object.assign(document.createElement('span'), { className: 'text-sm' });
    canvasElement.append(probe);
    await expect(getComputedStyle(probe).fontSize).toBe(
      `${parseFloat(design.find((v) => v.name === '--pp-text-body')!.value) * 16}px`,
    );
  },
};
