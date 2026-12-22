import { i18n } from '#i18n';
import { useState, type FormEvent } from 'react';
import { Show } from '@/components/Show';
import { Button, Input, Label, TextField } from '@/components/ui';
import { askClaude } from './claude';

/** Demo: one prompt to Claude through Pinpoint's server, and its answer. */
export function ClaudeTest() {
  const [prompt, setPrompt] = useState(() => i18n.t('claude.example'));
  const [answer, setAnswer] = useState<{ text: string; seconds: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !prompt.trim()) return;
    setBusy(true);
    setError(undefined);
    setAnswer(undefined);
    const start = performance.now();
    try {
      const text = await askClaude(prompt);
      setAnswer({ text, seconds: ((performance.now() - start) / 1000).toFixed(1) });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-semibold">Claude</h2>
      <form className="flex flex-col gap-3" onSubmit={(e) => void submit(e)}>
        <TextField value={prompt} onChange={setPrompt}>
          <Label>{i18n.t('claude.prompt')}</Label>
          <Input />
        </TextField>
        <Button type="submit" className="self-end" isPending={busy} isDisabled={!prompt.trim()}>
          {i18n.t('claude.ask')}
        </Button>
      </form>
      <Show when={error} as="p" role="alert" className="text-sm text-danger">
        {error}
      </Show>
      <Show when={answer} role="status" className="flex flex-col gap-1">
        {(a) => (
          <>
            <p className="text-sm whitespace-pre-wrap">{a.text}</p>
            <p className="text-sm text-muted">{i18n.t('claude.seconds', [a.seconds])}</p>
          </>
        )}
      </Show>
    </section>
  );
}
