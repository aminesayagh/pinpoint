// React Scan (performance review, MAS-223): outlines each component as it renders, with a
// toolbar to inspect why. Imported first in each React page (it must load before React), and on
// only in `pnpm dev`; the built extension ships it switched off.
import { scan } from 'react-scan';

scan({ enabled: import.meta.env.DEV, trackUnnecessaryRenders: true });
