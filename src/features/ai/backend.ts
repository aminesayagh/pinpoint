// Asks Pinpoint's backend to run an agent. The answer is a stream of AG-UI events
// (https://docs.ag-ui.com): one `problem` for each problem found.
import { HttpAgent } from '@ag-ui/client';
import { AGENT, type Agent } from '../../lib/db.ts';

/** ponytail: on this computer until Pinpoint is open to other people (#192). */
export const BACKEND = 'http://127.0.0.1:8790';
const MOST_WAIT = 60_000;

const NAMES: Partial<Record<Agent, string>> = { [AGENT.prices]: 'prices' };

export interface Problem {
  /** The id of the part of the page it is about. */
  part: number;
  text: string;
  why_it_matters: string;
  developer_text: string;
}

export interface Check {
  title: string;
  parts: { id: number; tag: string; text: string; box: number[] }[];
  measured: string[];
  /** Already in the review: never found twice. */
  known: string[];
  language: 'en' | 'fr';
}

/** The problems found; none is a fine answer. Throws when the check couldn't be done. */
export async function check(
  agent: Agent,
  asked: Check,
  picture: { data: string; mimeType: string; width: number; height: number },
  headers?: Record<string, string>,
): Promise<Problem[]> {
  const { data: value, mimeType, width, height } = picture;
  const http = new HttpAgent({
    url: `${BACKEND}/api/v1/agents/${NAMES[agent]}`,
    headers,
    initialState: asked,
    initialMessages: [
      {
        id: crypto.randomUUID(),
        role: 'user',
        content: [
          {
            type: 'image',
            source: { type: 'data', value, mimeType },
            metadata: { width, height },
          },
        ],
      },
    ],
  });
  const abortController = new AbortController();
  const timer = setTimeout(() => abortController.abort(), MOST_WAIT);
  const problems: Problem[] = [];
  let failed: string | undefined;
  let finished = false;
  try {
    await http.runAgent(
      { abortController },
      {
        onCustomEvent: ({ event }) => {
          if (event.name === 'problem') problems.push(event.value as Problem);
        },
        onRunErrorEvent: ({ event }) => {
          failed = event.message;
        },
        onRunFinishedEvent: () => {
          finished = true;
        },
      },
    );
  } finally {
    clearTimeout(timer);
  }
  // A stream cut short is not "nothing to report".
  if (failed !== undefined || !finished) throw new Error(failed || 'the answer was cut short');
  return problems;
}
