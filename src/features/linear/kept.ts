// What Pinpoint keeps from Linear, so it asks Linear only once: the core, apart from Chrome's
// storage so tests can load it (linearCache.ts binds it). Kept for one connection only: once
// Linear is disconnected or connected again, what was kept counts for nothing.

export interface Kept {
  /** The connection the values belong to (its connected_at). */
  connection?: string;
  values: Record<string, unknown>;
}

export function createKept(
  store: { get: () => Promise<Kept>; set: (k: Kept) => Promise<void> },
  /** The current connection, or undefined when disconnected (nothing kept then). */
  connection: () => Promise<string | undefined>,
) {
  const asking = new Map<string, Promise<unknown>>();
  // One write after another: two at once would each keep the other's old values.
  let writes = Promise.resolve();
  const change = (update: (values: Record<string, unknown>) => Record<string, unknown>) =>
    (writes = writes.then(async () => {
      const now = await connection();
      const k = await store.get();
      await store.set({ connection: now, values: update(k.connection === now ? k.values : {}) });
    }));

  /** The kept value of `key`, or `ask` Linear once and keep its answer. */
  async function kept<T>(key: string, ask: () => Promise<T>): Promise<T> {
    const now = await connection();
    const k = await store.get();
    if (now && k.connection === now && key in k.values) return k.values[key] as T;
    let asked = asking.get(key) as Promise<T> | undefined;
    if (!asked) {
      asked = ask()
        .then(async (v) => {
          // Disconnected meanwhile: nothing to keep it for.
          if ((await connection()) === now) await change((values) => ({ ...values, [key]: v }));
          return v;
        })
        .finally(() => asking.delete(key));
      asking.set(key, asked);
    }
    return asked;
  }

  /** Forgets the kept values whose key matches (all of them by default): asked again next time. */
  const forget = (match: (key: string) => boolean = () => true) =>
    change((values) => Object.fromEntries(Object.entries(values).filter(([k]) => !match(k))));

  return { kept, forget };
}
