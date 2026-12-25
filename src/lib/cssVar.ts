/**
 * A design variable's value as the stylesheet sets it (tokens.css, styles.css, undecided.css), for a style
 * Motion animates itself: it corrects corners and shadows during a layout animation only when it
 * can read their values, which a var() hides.
 */
export const cssVar = (name: `--pp-${string}`) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();
