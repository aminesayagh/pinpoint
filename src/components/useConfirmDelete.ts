import { i18n } from '#i18n';
import { useEffect, useRef, useState } from 'react';

/**
 * Delete in a ⋯ menu: the first press asks ("Delete" becomes "Are you sure?"), the next one
 * deletes. The menu stays open in between. A double or triple click on "Delete" only asks: a
 * click that the browser counts as the second (or third) of a series, by the system's
 * double-click time, never confirms; nor does a key held down. The confirm is a click after that
 * time, or a new key press. Closing the menu cancels. One per list: each menu is named by its
 * owner's id.
 */
export function useConfirmDelete() {
  const [open, setOpen] = useState<string>(); // the menu shown
  const [asked, setAsked] = useState<string>();
  // Whether the click being handled repeats the one before. React Aria runs the item's action in
  // its click handler (a key press clicks it too, with a count of 0); these listeners, on the
  // document's capture phase, run before it.
  const repeat = useRef(false);
  const held = useRef(false);
  useEffect(() => {
    const key = (e: KeyboardEvent) => void (held.current = e.repeat);
    const up = () => void (held.current = false);
    const click = (e: MouseEvent) =>
      void (repeat.current = e.detail > 1 || (e.detail === 0 && held.current));
    document.addEventListener('keydown', key, true);
    document.addEventListener('keyup', up, true);
    document.addEventListener('click', click, true);
    return () => {
      document.removeEventListener('keydown', key, true);
      document.removeEventListener('keyup', up, true);
      document.removeEventListener('click', click, true);
    };
  }, []);
  return {
    /** For the Dropdown: open or closed from here. */
    menu: (id: string, onOpenChange?: (open: boolean) => void) => ({
      isOpen: open === id,
      onOpenChange(o: boolean) {
        setOpen(o ? id : undefined);
        if (!o) setAsked(undefined);
        onOpenChange?.(o);
      },
    }),
    /** The Delete item's text: `name` when it says what it deletes ("Delete client"). */
    label: (id: string, name = i18n.t('common.delete')) =>
      asked === id ? i18n.t('common.sure') : name,
    /** The Delete item pressed: the first press asks; the next one closes the menu and deletes. */
    press(id: string, onDelete: () => void) {
      if (asked !== id) return setAsked(id);
      if (repeat.current) return; // a double or triple click, or a key held down
      setOpen(undefined);
      setAsked(undefined);
      onDelete();
    },
  };
}
