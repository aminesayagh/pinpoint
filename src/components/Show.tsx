// The extension's two kinds of animation, each set once here, so Motion's settings live nowhere
// else:
// - what appears, disappears or changes with a state fades: Show (one condition), Switch and
//   Match (if, else if, else), Variant (one view per value), For (a list whose items come and go).
//   Ported from Intervio's ui-kit (services/ui-kit/views/Show.tsx); For added.
// - what changes size grows or shrinks: Resize (the box), Keep (what is inside it, moved and
//   never stretched).
import { AnimatePresence, motion, useReducedMotion, type MotionStyle } from 'motion/react';
import {
  Children,
  createContext,
  useContext,
  isValidElement,
  type ComponentType,
  type HTMLAttributes,
  type ReactElement,
  type ReactNode,
  type Ref,
} from 'react';

const EASE = [0.2, 0.8, 0.2, 1] as const;
/** How sizes change: the same timing everywhere. */
export const resize = { duration: 0.25, ease: EASE };
/** A large box (the toolkit's bar) takes longer: the same change over a longer way reads calmer. */
const resizeLarge = { duration: 0.4, ease: EASE };
/** The sizes' timing of the Resize around: what moves inside it follows the box's pace. */
const Timing = createContext(resize);

/** How things come in and go: a short fade and rise, the same everywhere. */
export const appear = {
  initial: { opacity: 0, y: -4, scale: 0.98 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: -4, scale: 0.98 },
  // Moved by a layout animation (the `layout` prop): with the sizes' timing.
  transition: { duration: 0.22, ease: EASE, layout: resize },
};

/** A panel that unfolds from what opened it (a list under a bar): its height grows from 0. */
const unfold = {
  initial: { opacity: 0, height: 0 },
  animate: { opacity: 1, height: 'auto' },
  exit: { opacity: 0, height: 0 },
  transition: resize,
};

/** The value once it made the content show: never empty, false, 0 or ''. */
type Truthy<W> = Exclude<W, null | undefined | false | 0 | ''>;

/** Content, or a function of the value that made it show (narrowed, never empty). */
type Content<W> = ReactNode | ((value: Truthy<W>) => ReactNode);

/** Motion's own handlers, typed differently from the DOM's: not passed through. */
type MotionClash =
  | 'children'
  | 'style'
  | 'onDrag'
  | 'onDragStart'
  | 'onDragEnd'
  | 'onAnimationStart'
  | 'onAnimationEnd'
  | 'onAnimationIteration';

const TAGS = {
  div: motion.div,
  span: motion.span,
  p: motion.p,
  footer: motion.footer,
  li: motion.li,
};

type Box = Omit<HTMLAttributes<HTMLElement>, MotionClash> & {
  /**
   * The element around the content: a tag (a span inside a line of text), or a component made
   * animatable once, at module level: `const MotionCard = motion.create(Card)`.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- any component Motion made
  as?: keyof typeof TAGS | ComponentType<any>;
  ref?: Ref<HTMLDivElement>;
  /** Radius and shadow belong here, where Motion keeps them from stretching while it resizes. */
  style?: MotionStyle;
  /** Motion's layout animation, for content in a box that changes size ("position": moved only). */
  layout?: boolean | 'position';
  onLayoutAnimationStart?: () => void;
  onLayoutAnimationComplete?: () => void;
  /**
   * The leaving content steps out of the layout at once, so what is around it moves while it
   * fades (in a bar that shrinks, a list). Otherwise it fades out before the next comes in.
   */
  pop?: boolean;
  /** Unfolds instead of fading in place: for a panel that grows out of what opened it. */
  grow?: boolean;
};

const render = <W,>(content: Content<W>, value: W) =>
  typeof content === 'function' ? content(value as Truthy<W>) : content;

/** The Motion props for coming and going; no movement and no delay for reduced motion. */
function useFade(grow?: boolean) {
  const reduce = useReducedMotion();
  const timing = useContext(Timing);
  if (reduce)
    return {
      initial: { opacity: 0 },
      animate: { opacity: 1 },
      exit: { opacity: 0 },
      transition: { duration: 0 },
    };
  if (grow) return unfold;
  // In a large box (the toolkit's bar), what comes and goes takes the box's time: it doesn't land
  // before the box has made room, nor vanish before the box has shrunk (the box clips it).
  if (timing === resizeLarge)
    return {
      ...appear,
      // Leaving, it no longer takes clicks: what slides in under it gets them.
      exit: {
        ...appear.exit,
        pointerEvents: 'none' as const,
        transition: { ...appear.transition, duration: timing.duration },
      },
      transition: { ...appear.transition, duration: timing.duration, layout: timing },
    };
  return { ...appear, transition: { ...appear.transition, layout: timing } };
}

function Appear({
  viewKey,
  children,
  as = 'div',
  pop,
  grow,
  ...box
}: Box & { viewKey: string | number | null; children: ReactNode }) {
  const fade = useFade(grow);
  const Element = (typeof as === 'string' ? TAGS[as] : as) as typeof motion.div;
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
}: Omit<Box, 'pop' | 'grow'> & {
  each: readonly T[];
  by: (item: T) => string | number;
  children: (item: T) => ReactNode;
}) {
  const fade = useFade();
  const Element = (typeof as === 'string' ? TAGS[as] : as) as typeof motion.div;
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

/**
 * A box whose size changes (a row opening, the toolkit's bar): it takes its new size at once and
 * Motion draws the change from the old one, with the sizes' timing (`large`: a longer one). What
 * is inside goes in Keep, or it is stretched along with the box.
 */
export function Resize({
  as = 'div',
  large,
  children,
  ...box
}: Box & { large?: boolean; children?: ReactNode }) {
  const reduce = useReducedMotion();
  const Element = (typeof as === 'string' ? TAGS[as] : as) as typeof motion.div;
  const timing = large ? resizeLarge : resize;
  return (
    <Timing.Provider value={timing}>
      <Element layout transition={reduce ? { duration: 0 } : timing} {...box}>
        {children}
      </Element>
    </Timing.Provider>
  );
}

/** Inside a Resize: moved to its new place while the box changes size, never stretched. */
export function Keep({ as = 'div', children, ...box }: Box & { children?: ReactNode }) {
  const reduce = useReducedMotion();
  const resize = useContext(Timing);
  const Element = (typeof as === 'string' ? TAGS[as] : as) as typeof motion.div;
  return (
    <Element layout="position" transition={reduce ? { duration: 0 } : resize} {...box}>
      {children}
    </Element>
  );
}
