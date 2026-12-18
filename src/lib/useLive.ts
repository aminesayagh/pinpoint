import { useEffect, useRef, useState } from 'react';
import { onChange } from './db';
import { keep } from './keep';

/**
 * Runs `load` now and again after every local data change. `key` restarts it (e.g. a session id).
 * Only the latest load counts: an earlier one finishing late never overwrites it. `loading`: no
 * load has finished yet for this key, so an undefined `value` doesn't mean "missing" yet.
 * MAS-225: a reload that finds the same data changes nothing, and draws nothing again (keep).
 */
export function useLive<T>(load: () => Promise<T>, key = '') {
  const [state, setState] = useState<{ key: string; value?: T; error?: Error }>();
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });
  useEffect(() => {
    let latest = 0;
    let live = true;
    const run = () => {
      const n = ++latest;
      void loadRef.current().then(
        (value) =>
          live &&
          n === latest &&
          setState((s) => {
            const prev = s?.key === key ? s.value : undefined;
            const kept = keep(prev, value);
            return s?.key === key && !s.error && kept === prev ? s : { key, value: kept };
          }),
        (error: Error) =>
          live &&
          n === latest &&
          setState((s) => ({ key, value: s?.key === key ? s.value : undefined, error })),
      );
    };
    run();
    const off = onChange(run);
    return () => {
      live = false;
      off();
    };
  }, [key]);
  const current = state?.key === key ? state : undefined;
  return { value: current?.value, error: current?.error, loading: !current };
}
