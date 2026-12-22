// Asks Claude through Pinpoint's server (demo/claude_server.py), which only passes the prompt on.
import { i18n } from '#i18n';

const SERVER = 'http://127.0.0.1:8788';

export async function askClaude(prompt: string) {
  const res = await fetch(SERVER, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ prompt }),
    signal: AbortSignal.timeout(65_000),
  }).catch(() => Promise.reject(new Error(i18n.t('claude.noServer'))));
  const { answer, error } = (await res.json()) as { answer?: string; error?: string };
  if (!answer) throw new Error(i18n.t('claude.failed', [error ?? String(res.status)]));
  return answer;
}
