// The last 12 months on the dashboard's Projects page (UC-335, design: Activity, H01 and H02): one
// dot a day, one column a week. The more there was that day, the larger the dot.
import { i18n } from '#i18n';
import { memo, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ToggleTabs, Tooltip } from '@/components/ui';
import { LANG } from '@/lib/locale';

const KINDS = ['comments', 'issues', 'stories'] as const;
export type Kind = (typeof KINDS)[number];

const WEEKS = 52;
/** Half a tooltip, in weeks. */
const EDGE = 7;
// In sixteenths of a day's square, as the design's pixels: the largest dot, one alone, none.
const LARGEST = 15;
const ONE = 3.7;
const NONE = 3;
/** The busiest day has the largest dot, but not before this many: a quiet year stays light. */
const BUSY = 17;

const COLUMNS = {
  display: 'grid',
  gridTemplateColumns: `repeat(${WEEKS}, minmax(0, 1rem))`,
  justifyContent: 'space-between',
};
const dot =
  'aspect-square rounded-full transition-[scale,background-color] duration-300 ease-out-quint motion-reduce:transition-none';

/** The area grows with the count, not the width: 4 looks like twice 2. */
const scaleOf = (count: number, most: number) =>
  (count ? Math.max(ONE, LARGEST * Math.sqrt(count / Math.max(most, BUSY))) : NONE) / 16;

/** The days shown: from a Monday, 52 weeks up to today, which is the last one. */
function yearTo(today: Date) {
  const length = (WEEKS - 1) * 7 + ((today.getDay() + 6) % 7) + 1;
  return Array.from(
    { length },
    (_, i) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - (length - 1 - i)),
  );
}

const Dots = memo(function Dots({ counts }: { counts: readonly number[] }) {
  const most = Math.max(...counts);
  return counts.map((count, i) => (
    <span
      key={i}
      className={`${dot} ${count ? 'bg-accent' : 'bg-foreground/15'}`}
      style={{ scale: scaleOf(count, most) }}
    />
  ));
});

/** Each month under the week that holds its 1st day. */
const Months = memo(function Months({ days }: { days: readonly Date[] }) {
  const starts = days.flatMap((day, i) =>
    i === 0 || day.getDate() === 1 ? [{ day, week: Math.floor(i / 7) }] : [],
  );
  // The first week's month gives way when the next one starts too close to it.
  if (starts[1] && starts[1].week < 3) starts.shift();
  return (
    <div aria-hidden style={COLUMNS} className="mt-small h-4 text-xs text-muted">
      {starts.map(({ day, week }) => (
        <span key={week} className="w-0 whitespace-nowrap" style={{ gridColumnStart: week + 1 }}>
          {day.toLocaleDateString(LANG, { month: 'short' })}
        </span>
      ))}
    </div>
  );
});

const STEPS: Record<string, number> = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 };

function Year({ kind, counts, days }: { kind: Kind; counts: number[]; days: Date[] }) {
  const [at, setAt] = useState<number>();
  const chosen = useRef<HTMLSpanElement>(null);
  const last = days.length - 1;
  const words = (i: number) => ({
    count: i18n.t(`activity.${kind}Day`, counts[i]!, [counts[i]!.toLocaleString(LANG)]),
    date: days[i]!.toLocaleDateString(LANG, { weekday: 'long', day: 'numeric', month: 'long' }),
  });
  const read = words(at ?? last);
  const week = Math.floor((at ?? last) / 7);
  const row = ((at ?? last) % 7) + 1;

  /** The day under the mouse, counted from the squares: no gap between two days. */
  const find = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const square = (e.currentTarget.firstElementChild as HTMLElement).offsetWidth;
    const nth = (from: number, size: number, count: number) =>
      Math.min(count, Math.max(0, Math.round((from - square / 2) / ((size - square) / count))));
    const i =
      nth(e.clientX - box.left, box.width, WEEKS - 1) * 7 + nth(e.clientY - box.top, box.height, 6);
    setAt(i > last ? undefined : i);
  };
  const move = (e: KeyboardEvent) => {
    const step = STEPS[e.key];
    if (!step) return;
    e.preventDefault();
    const next = (at ?? last) + step;
    if (next >= 0 && next <= last) setAt(next);
  };

  return (
    <div>
      {/* One stop for the keyboard, then the arrows go from day to day. */}
      <div
        role="slider"
        tabIndex={0}
        aria-label={i18n.t('activity.day')}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={at ?? last}
        aria-valuetext={`${read.count}, ${read.date}`}
        onPointerMove={find}
        onPointerLeave={() => setAt(undefined)}
        onFocus={(e) => e.currentTarget.matches(':focus-visible') && setAt(last)}
        onBlur={() => setAt(undefined)}
        onKeyDown={move}
        style={{ ...COLUMNS, gridTemplateRows: 'repeat(7, auto)', gridAutoFlow: 'column' }}
        className="relative gap-y-[0.175rem] rounded-small outline-none focus-visible:status-focused"
      >
        <Dots counts={counts} />
        {at !== undefined && (
          <span
            ref={chosen}
            // Absolute: over its day, without taking a place in the grid from the others.
            className="pointer-events-none absolute inset-0 rounded-full bg-foreground"
            style={{
              gridArea: `${row} / ${week + 1} / ${row + 1} / ${week + 2}`,
              scale: scaleOf(counts[at]!, Math.max(...counts)),
            }}
          />
        )}
      </div>
      <Months days={days} />
      {at !== undefined && (
        <Tooltip key={at} isOpen>
          <Tooltip.Content
            triggerRef={chosen}
            // Near an edge of the card, the tooltip stays inside it.
            placement={week < EDGE ? 'top start' : week >= WEEKS - EDGE ? 'top end' : 'top'}
            className="pointer-events-none data-entering:animate-none data-exiting:hidden"
          >
            {read.count}
            <span className="text-muted">{` · ${read.date}`}</span>
          </Tooltip.Content>
        </Tooltip>
      )}
    </div>
  );
}

export function ActivityCard({
  counts,
  today,
}: {
  /** For each kind, one number a day; the last one is today. Older days than given count as none. */
  counts: Record<Kind, readonly number[]>;
  today: Date;
}) {
  const [kind, setKind] = useState<Kind>('comments');
  const days = useMemo(() => yearTo(today), [today]);
  const given = counts[kind];
  const shown = days.map((_, i) => given[given.length - days.length + i] ?? 0);
  const total = shown.reduce((sum, n) => sum + n, 0);
  return (
    <section className="flex flex-col gap-large rounded-card bg-surface p-large shadow-surface">
      <div className="flex items-baseline justify-between gap-large">
        <p className="flex items-baseline gap-small text-sm text-muted">
          <span className="text-2xl font-semibold tracking-tight text-foreground tabular-nums">
            {total.toLocaleString(LANG)}
          </span>
          {i18n.t(`activity.${kind}Year`, total)}
        </p>
        <ToggleTabs
          label={i18n.t('activity.shown')}
          tabs={KINDS.map((id) => ({ id, label: i18n.t(`activity.${id}`) }))}
          value={kind}
          onChange={setKind}
        />
      </div>
      <Year kind={kind} counts={shown} days={days} />
    </section>
  );
}
