import { useEffect, useRef, useState } from 'react';

/**
 * Delete in a ⋯ menu: the first press asks ("Delete" becomes "Are you sure?"), the next one
 * deletes. The menu stays open in between. A double or triple click on "Delete" only asks: a
 * click that the browser counts as the second (or third) of a series, by the system's
 * double-click time, never confirms. The confirm is a click after that time, or the keyboard.
 * Closing the menu cancels, even during the moment a confirm waits. One per list: each menu is
 * named by its owner's id.
 */
export function useConfirmDelete() {
  const [open, setOpen] = useState<string>(); // the menu shown
  const [asked, setAsked] = useState<string>();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // When the last click came that was part of a series (its count, `detail`, 2 or more). React
  // Aria cancels the menu item's mousedown, not its click.
  const seriesAt = useRef(0);
  useEffect(() => {
    const click = (e: MouseEvent) => void (e.detail > 1 && (seriesAt.current = Date.now()));
    document.addEventListener('click', click, true);
    return () => {
      document.removeEventListener('click', click, true);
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
      if (asked !== id) return setAsked(id);
      const at = Date.now();
      // The press comes on pointer up, its click right after: wait for it.
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        if (seriesAt.current >= at) return; // a double or triple click
        setOpen(undefined);
        setAsked(undefined);
        onDelete();
      }, 50);
    },
  };
}
