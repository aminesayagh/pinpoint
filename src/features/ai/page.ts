// The page's side of an agent's check (content script): reads the screen, runs the agent's tool, and
// later says which element each problem is on.
import { AGENT, type Agent } from '@/lib/db';
import type { PageContext, ScreenRead } from '@/lib/messages';
import { pageContext } from '@/features/selection/context';
import { measurePrices } from './prices';
import { hideForPicture, readScreen, type Part } from './screen';

const TOOLS: Partial<Record<Agent, (parts: Part[]) => string[]>> = {
  [AGENT.prices]: measurePrices,
};

/** Longest time Pinpoint stays hidden, if the background never says the picture is taken. */
const MOST_HIDDEN = 3000;
const MOST_KEPT = 120_000;

export function createReader() {
  /** By reading: the elements of its parts, kept until the agent has answered. */
  const readings = new Map<string, HTMLElement[]>();
  const showing = new Map<string, () => void>();

  return {
    async read(id: string, agent: Agent): Promise<ScreenRead> {
      const { screen, nodes } = readScreen();
      readings.set(id, nodes);
      setTimeout(() => readings.delete(id), MOST_KEPT); // the check failed, or took too long
      const show = hideForPicture();
      const timer = setTimeout(() => this.shown(id), MOST_HIDDEN);
      showing.set(id, () => {
        clearTimeout(timer);
        show();
      });
      // Two frames: the page is drawn without them.
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return { page_url: location.href, screen, measured: TOOLS[agent]?.(screen.parts) ?? [] };
    },
    /** Shows everything again. False: it already was, the picture may show what must be hidden. */
    shown(id: string) {
      showing.get(id)?.();
      return showing.delete(id);
    },
    describe(id: string, ids: number[]): (PageContext | null)[] {
      const nodes = readings.get(id);
      readings.delete(id);
      return ids.map((n) => {
        const el = nodes?.[n - 1];
        return el?.isConnected ? pageContext(el) : null;
      });
    },
  };
}
