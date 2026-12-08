import { useState } from 'react';

/**
 * Delete in a ⋯ menu: the first press asks ("Delete" becomes "Are you sure?"), the next one
 * deletes. The menu stays open in between, so a quick confirming press counts; only a
 * double-click on "Delete" (two presses within 500 ms, Windows' default) counts once. Closing the menu cancels.
 * One per list: each menu is named by its owner's id.
 */
export function useConfirmDelete() {
  const [open, setOpen] = useState<string>(); // the menu shown
  const [asked, setAsked] = useState<{ id: string; at: number }>();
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
    label: (id: string) => (asked?.id === id ? 'Are you sure?' : 'Delete'),
    /** The Delete item pressed: true when this press deletes (the menu then closes). */
    press(id: string) {
      if (asked?.id !== id) {
        setAsked({ id, at: Date.now() });
        return false;
      }
      if (Date.now() - asked.at < 500) return false; // the same double-click
      setOpen(undefined);
      setAsked(undefined);
      return true;
    },
  };
}
