// What appears, disappears or changes with a state, with one animation for the whole extension:
// Show (one condition), Switch and Match (if, else if, else), Variant (one view per value), For (a
// list whose items come and go). Ported from Intervio's ui-kit (services/ui-kit/views/Show.tsx),
// For added; on Pinpoint's own fade, so Motion's settings live here and nowhere else.
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Children,
  isValidElement,
  type HTMLAttributes,
  type ReactElement,
  type ReactNode,
} from 'react';

/** How things come in and go: a short fade and rise, the same everywhere. */
export const appear = {
  initial: { opacity: 0, y: -4, scale: 0.98 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: -4, scale: 0.98 },
  transition: { duration: 0.16, ease: [0.2, 0.8, 0.2, 1] as const },
};

/** The value once it made the content show: never empty, false, 0 or ''. */
type Truthy<W> = Exclude<W, null | undefined | false | 0 | ''>;

/** Content, or a function of the value that made it show (narrowed, never empty). */
type Content<W> = ReactNode | ((value: Truthy<W>) => ReactNode);

/** Motion's own handlers, typed differently from the DOM's: not passed through. */
type MotionClash =
  | 'children'
  | 'onDrag'
  | 'onDragStart'
  | 'onDragEnd'
  | 'onAnimationStart'
  | 'onAnimationEnd'
  | 'onAnimationIteration';

type Box = Omit<HTMLAttributes<HTMLElement>, MotionClash> & {
  /** The element around the content: a span inside a line of text, a div otherwise. */
  as?: 'div' | 'span' | 'p' | 'footer' | 'li';
  /** Motion's layout animation, for content in a box that changes size ("position": moved only). */
  layout?: boolean | 'position';
  /**
   * The leaving content steps out of the layout at once, so what is around it moves while it
   * fades (in a bar that shrinks, a list). Otherwise it fades out before the next comes in.
   */
  pop?: boolean;
};

const render = <W,>(content: Content<W>, value: W) =>
  typeof content === 'function' ? content(value as Truthy<W>) : content;

const ELEMENT = {
  div: motion.div,
  span: motion.span,
  p: motion.p,
  footer: motion.footer,
  li: motion.li,
};

/**
 * Fades content in and out when it appears or changes, instead of a jump; no movement and no
 * delay when the reviewer asked their system to reduce motion.
 */
/** The fade's Motion props; no movement and no delay when the system asks for less motion. */
function useFade() {
  const reduce = useReducedMotion();
  return reduce
    ? {
        initial: { opacity: 0 },
        animate: { opacity: 1 },
        exit: { opacity: 0 },
        transition: { duration: 0 },
      }
    : appear;
}

function Appear({
  viewKey,
  children,
  as = 'div',
  pop,
  ...box
}: Box & { viewKey: string | number | null; children: ReactNode }) {
  const fade = useFade();
  const Element = ELEMENT[as];
  return (
    <AnimatePresence initial={false} mode={pop ? 'popLayout' : 'wait'}>
      {viewKey !== null && (
        <Element key={viewKey} {...box} {...fade}>
          {children}
        </Element>
      )}
    </AnimatePresence>
  );
}

/**
 * A list whose items come and go, each on its own key, with the same fade; the others move to
 * their new place when `layout` is set. Each item is wrapped in its own element (the box props).
 * `<For each={answers} by={(a) => a.id} layout="position">{(a) => <Answer a={a} />}</For>`
 */
export function For<T>({
  each,
  by,
  children,
  as = 'div',
  ...box
}: Omit<Box, 'pop'> & {
  each: readonly T[];
  by: (item: T) => string | number;
  children: (item: T) => ReactNode;
}) {
  const fade = useFade();
  const Element = ELEMENT[as];
  // popLayout: a leaving item steps out at once, so the others close the gap while it fades.
  return (
    <AnimatePresence initial={false} mode="popLayout">
      {each.map((item) => (
        <Element key={by(item)} {...box} {...fade}>
          {children(item)}
        </Element>
      ))}
    </AnimatePresence>
  );
}

const shownId = (content: ReactNode, id: string | number) =>
  content == null || content === false ? null : id;

/**
 * Shows its children when `when` is true (or set), the fallback otherwise, with the fade.
 * `<Show when={error}>{(message) => <p>{message}</p>}</Show>`
 */
export function Show<W>({
  when,
  fallback = null,
  children,
  ...box
}: Box & { when: W; fallback?: ReactNode; children: Content<W> }) {
  const shown = Boolean(when);
  const content = shown ? render(children, when) : fallback;
  return (
    <Appear viewKey={shownId(content, shown ? 1 : 0)} {...box}>
      {content}
    </Appear>
  );
}

type MatchProps<W> = { when: W; children: Content<W> };

/** One case of a Switch: shown when it is the first whose `when` is true. */
export function Match<W>(props: MatchProps<W>): ReactNode {
  void props; // read by Switch; a Match renders nothing by itself
  return null;
}

/**
 * Shows the first Match whose `when` is true (the fallback when none is), with the fade between
 * cases: for states such as loading, failed, shown.
 */
export function Switch({
  fallback = null,
  children,
  ...box
}: Box & { fallback?: ReactNode; children: ReactNode }) {
  const cases = Children.toArray(children).filter(
    (child): child is ReactElement<MatchProps<unknown>> =>
      isValidElement(child) && child.type === Match,
  );
  const index = cases.findIndex((match) => Boolean(match.props.when));
  const content =
    index >= 0 ? render(cases[index]!.props.children, cases[index]!.props.when) : fallback;
  return (
    <Appear viewKey={shownId(content, index)} {...box}>
      {content}
    </Appear>
  );
}

/**
 * Shows the view for the current option of a value, like a `switch (value)`:
 * `<Variant value={mode} views={{ edit: () => <Field />, read: () => <Text /> }} />`. Each option
 * is its own animation key, so the old view fades out as the new one comes in. Views are
 * functions, so only the chosen one is built; an option without a view shows the fallback.
 */
export function Variant<K extends string>({
  value,
  views,
  fallback = null,
  ...box
}: Box & {
  value: K;
  views: Partial<Record<K, () => ReactNode>>;
  fallback?: ReactNode;
}) {
  const view = views[value];
  const content = view ? view() : fallback;
  return (
    <Appear viewKey={shownId(content, view ? value : '\0fallback')} {...box}>
      {content}
    </Appear>
  );
}
