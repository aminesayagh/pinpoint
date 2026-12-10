import { useEffect, useRef, useState } from 'react';

/** Longer than most double-clicks, shorter than reading "Are you sure?" and pressing it. */
const DOUBLE_CLICK = 400;

/**
 * Delete in a ⋯ menu: the first press asks ("Delete" becomes "Are you sure?"), the next one
 * deletes. The menu stays open in between. A double-click on "Delete" only asks: the browser
 * sends a `dblclick` right after its second click, so a confirming press waits a moment and is
 * ignored when one came within DOUBLE_CLICK of asking. A press without one (the keyboard, or a
 * click elsewhere on the item) deletes at once, and so does any press after DOUBLE_CLICK.
 * Closing the menu cancels, even during that moment. One per list: each menu is named by its
 * owner's id.
 */
export function useConfirmDelete() {
  const [open, setOpen] = useState<string>(); // the menu shown
  const [asked, setAsked] = useState<string>();
  const askedAt = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // When the last double-click came. React Aria cancels the menu item's mousedown, which hides
  // the click count, but not the dblclick event.
  const doubleAt = useRef(0);
  useEffect(() => {
    const double = () => void (doubleAt.current = Date.now());
    document.addEventListener('dblclick', double, true);
    return () => {
      document.removeEventListener('dblclick', double, true);
      clearTimeout(timer.current);
    };
  }, []);
  return {
    /** For the Dropdown: open or closed from here. */
    menu: (id: string, onOpenChange?: (open: boolean) => void) => ({
      isOpen: open === id,
      onOpenChange(o: boolean) {
        setOpen(o ? id : undefined);
        if (!o) {
          setAsked(undefined);
          clearTimeout(timer.current);
        }
        onOpenChange?.(o);
      },
    }),
    label: (id: string) => (asked === id ? 'Are you sure?' : 'Delete'),
    /** The Delete item pressed: the first press asks; the next one closes the menu and deletes. */
    press(id: string, onDelete: () => void) {
      const at = Date.now();
      if (asked !== id) {
        askedAt.current = at;
        return setAsked(id);
      }
      // The click and its dblclick come together, right after the press.
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        // The second click of the double-click that asked.
        if (doubleAt.current >= at && at - askedAt.current < DOUBLE_CLICK) return;
        setOpen(undefined);
        setAsked(undefined);
        onDelete();
      }, 50);
    },
  };
}
