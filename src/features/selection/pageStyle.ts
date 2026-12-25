// The design's variables in the layers Pinpoint draws on the visited page. Our stylesheet doesn't
// reach their shadow roots, so they take the same files, as text, and nothing is copied. In there
// each value is !important: the page's own styles can't change it (an inner important wins over
// the page's rules for the host). Light by default; a part that follows the browser's theme says
// so with its own color-scheme.
// Text sizes: 1rem there is the site's own choice (many set html to 62.5%), so rem becomes em, from
// `medium`: the reader's own text size, whatever the site does. Set a size on elements with none
// above them: em multiply.
import tokens from '@/components/ui/theme/tokens.css?inline';
import styles from '@/components/ui/theme/styles.css?inline';
import undecided from '@/components/ui/theme/undecided.css?inline';

const important = (css: string) =>
  css.replace(/;/g, ' !important;').replace(/([\d.])rem\b/g, '$1em');

export const pageVariables = `${important(tokens)}
${important(styles)}
${important(undecided)}
:host { color-scheme: light !important; font: medium var(--pp-x-font-page) !important; }`;
