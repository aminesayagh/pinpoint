// What keeps the side panel open when a comment box opens on the page (MAS-263): an edit open in
// it, or a sending running. Counted in the panel's own document; anything else lets it close.
import { useEffect } from 'react';

let holds = 0;
/** Whether something in this document would be lost if it closed. */
export const held = () => holds > 0;
/** Holds this document open while `active`. */
export function useHold(active: boolean) {
  useEffect(() => {
    if (!active) return;
    holds++;
    return () => void holds--;
  }, [active]);
}
