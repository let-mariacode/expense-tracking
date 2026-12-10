import { useRef } from "react";

/**
 * Radix returns focus to the dialog's Trigger when it closes, but ours open from state, with no
 * Trigger, so focus would fall to the page. This remembers the element that had focus when the
 * dialog opened and gives it back on close. Spread the result on the Content element.
 */
export function useReturnFocus() {
  const opener = useRef<HTMLElement | null>(null);

  return {
    onOpenAutoFocus() {
      const active = document.activeElement;

      opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
    },

    onCloseAutoFocus(event: Event) {
      const target = opener.current;

      opener.current = null;

      if (target?.isConnected) {
        event.preventDefault();
        target.focus();
      }
    },
  };
}
