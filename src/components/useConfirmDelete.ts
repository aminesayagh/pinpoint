import { useEffect, useRef, useState } from 'react';

/**
 * Delete in a ⋯ menu: the first press asks ("Delete" becomes "Are you sure?"), the next one
 * deletes. The menu stays open in between. A double-click on "Delete" counts once, however slow
 * the system's double-click is: the browser sends a `dblclick` right after its second click, so a
 * confirming press waits a moment and deletes only if none came. A separate press, however quick,
 * deletes. Closing the menu cancels. One per list: each menu is named by its owner's id.
 */
export function useConfirmDelete() {
  const [open, setOpen] = useState<string>(); // the menu shown
  const [asked, setAsked] = useState<string>();
  // When the last double-click came. React Aria cancels the menu item's mousedown, which hides
  // the click count, but not the dblclick event.
  const doubleAt = useRef(0);
  useEffect(() => {
    const double = () => void (doubleAt.current = Date.now());
    document.addEventListener('dblclick', double, true);
    return () => document.removeEventListener('dblclick', double, true);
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
    label: (id: string) => (asked === id ? 'Are you sure?' : 'Delete'),
    /** The Delete item pressed: the first press asks; the next one closes the menu and deletes. */
    press(id: string, onDelete: () => void) {
      if (asked !== id) return setAsked(id);
      const at = Date.now();
      // The click and its dblclick come together, right after the press.
      setTimeout(() => {
        if (doubleAt.current >= at) return; // the second click of the double-click that asked
        setOpen(undefined);
        setAsked(undefined);
        onDelete();
      }, 50);
    },
  };
}
