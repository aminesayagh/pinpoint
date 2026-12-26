// The popup's dial (design: Popup, U01 to U15): a ring that turns under a needle. What is behind
// the needle is done, in color; one thin line per minute, or per quarter of a story's step.
import { useMotionValueEvent, useReducedMotion, useSpring } from 'motion/react';
import { useEffect, useState } from 'react';
import { tv } from '@/components/ui';

// The drawing's own units: 320 wide as the popup, the ring's center below it.
const [W, H, CX, CY, OUT, IN] = [320, 180, 160, 236, 212, 170];
/** Past this angle, a line is out of the picture. */
const EDGE = 72;

const point = (radius: number, angle: number) => {
  const a = (angle * Math.PI) / 180;
  return `${(CX + radius * Math.sin(a)).toFixed(2)} ${(CY - radius * Math.cos(a)).toFixed(2)}`;
};
const line = (angle: number) => `M${point(IN + 8, angle)}L${point(IN + 23, angle)}`;
/** A part of the ring, from one angle to another, its corners round. */
function band(from: number, to: number) {
  const c = Math.min(6, ((to - from) * IN * Math.PI) / 360); // never more than half its length
  const [o, i] = [(c / OUT) * 57.3, (c / IN) * 57.3];
  return (
    `M${point(OUT, from + o)}A${OUT} ${OUT} 0 0 1 ${point(OUT, to - o)}` +
    `Q${point(OUT, to)} ${point(OUT - c, to)}L${point(IN + c, to)}` +
    `Q${point(IN, to)} ${point(IN, to - i)}A${IN} ${IN} 0 0 0 ${point(IN, from + i)}` +
    `Q${point(IN, from)} ${point(IN + c, from)}L${point(OUT - c, from)}` +
    `Q${point(OUT, from)} ${point(OUT, from + o)}Z`
  );
}

/** Follows a value: a jump turns the dial, a second that passes just moves it. */
function useTurn(to: number) {
  const still = useReducedMotion();
  const spring = useSpring(to, { stiffness: 120, damping: 20 });
  const [at, setAt] = useState(to);
  useMotionValueEvent(spring, 'change', setAt);
  useEffect(() => {
    if (still || Math.abs(to - spring.get()) < 0.2) spring.jump(to);
    else spring.set(to);
  }, [to, still, spring]);
  return at;
}

export type DialLook = 'ready' | 'running' | 'paused' | 'failed' | 'full';
const paint = tv({
  slots: {
    ring: 'fill-accent',
    lines: 'stroke-accent-foreground',
    dot: 'fill-accent-foreground',
    needle: 'fill-accent stroke-accent',
  },
  variants: {
    look: {
      ready: { needle: 'fill-muted stroke-muted' },
      running: {},
      paused: {
        ring: 'fill-default-hover',
        lines: 'stroke-muted',
        dot: 'fill-foreground',
        needle: 'fill-muted stroke-muted',
      },
      failed: {
        ring: 'fill-danger',
        lines: 'stroke-danger-foreground',
        dot: 'fill-danger-foreground',
      },
      full: {},
    },
  },
});

export function Dial({
  look,
  now,
  dots = [],
  steps,
}: {
  look: DialLook;
  /** Where the needle is: in minutes, or in steps. */
  now: number;
  /** Where each comment came, in the same unit. */
  dots?: number[];
  /** A story: its number of steps. Its client's picture takes the needle's place. */
  steps?: number;
}) {
  const at = useTurn(now);
  const css = paint({ look });
  const full = look === 'full';
  const first = steps ? 1 : 0;
  const end = steps ?? Math.max(now, 1);
  // Ended: everything in view. Otherwise 5° per minute, 24° per step, around the needle.
  const angle = (v: number) =>
    full ? -44 + (88 * (v - first)) / Math.max(end - first, 1) : (v - at) * (steps ? 24 : 5);

  // One line per minute, stronger every 5; fewer when a long review is shown whole.
  const unit = steps ? 1 / 4 : full ? Math.ceil(end / 30) : 1;
  const strong = steps ? 4 : 5;
  const low = full || steps ? first : look === 'ready' ? at - 20 : Math.max(1, at - 20);
  const high = full || steps ? end : at + 20;
  const lines = { done: ['', ''], left: ['', ''] };
  for (let n = Math.ceil(low / unit); n * unit <= high; n++) {
    const a = angle(n * unit);
    if (Math.abs(a) > EDGE || (!full && Math.abs(a) < (steps ? 6 : 1.6))) continue;
    lines[full || (a < 0 && look !== 'ready') ? 'done' : 'left'][n % strong ? 0 : 1] += line(a);
  }
  // Its start is seen only when it is recent; it stops just before the needle.
  const start = angle(first) - (steps ? 6 : 0);
  const from = full || start < -55 ? -80 : start;
  const to = full ? 80 : steps ? 0 : -1.1;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} aria-hidden className="block w-full" fill="none">
      {look !== 'ready' && to - from > 0.5 && <path d={band(from, to)} className={css.ring()} />}
      <g strokeLinecap="round">
        <path d={lines.done[0]} strokeWidth={2} opacity={0.45} className={css.lines()} />
        <path d={lines.done[1]} strokeWidth={2.5} className={css.lines()} />
        <path d={lines.left[0]} strokeWidth={2} className="stroke-border" />
        <path
          d={lines.left[1]}
          strokeWidth={2.5}
          className={look === 'ready' ? 'stroke-border' : 'stroke-foreground'}
        />
      </g>
      {dots.map((v, i) => {
        // A new one shows at once, beside the needle rather than under it.
        const a = full ? angle(v) : Math.min(angle(v), steps ? -6.8 : -2.6);
        if (a < -EDGE) return null;
        const [x, y] = point(OUT - 10, a).split(' ');
        return <circle key={i} cx={x} cy={y} r={4} data-dot className={css.dot()} />;
      })}
      {!full && !steps && (
        <g className={css.needle()} strokeLinejoin="round" strokeLinecap="round">
          <path d="M160 14V70" strokeWidth={3} />
          <path d="M153 6H167L160 17Z" strokeWidth={2} />
        </g>
      )}
    </svg>
  );
}
