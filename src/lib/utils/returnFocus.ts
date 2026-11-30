/**
 * Returns the focus when a dialog closes. Radix only returns it to the dialog's trigger
 * button, but ours are opened by code, menus and shortcuts, so they have none. The menu
 * that opened a dialog is gone by then, so this remembers what had the focus before it.
 */

const LAYERS = "[role=dialog], [role=alertdialog], [role=menu], [role=listbox]";

let lastFocused: HTMLElement | null = null;

if (typeof document !== "undefined") {
  document.addEventListener("focusin", ({ target }) => {
    // Radix puts invisible focus guards around its layers.
    const isGuard = target instanceof Element && target.hasAttribute("data-radix-focus-guard");
    if (target instanceof HTMLElement && !isGuard && !target.closest(LAYERS)) {
      lastFocused = target;
    }
  });
}

let returning = false;

/** True while `returnFocus` moves the focus. Tooltips stay closed then. */
export function isReturningFocus(): boolean {
  return returning;
}

/** For `onCloseAutoFocus`. Does nothing if the caller already handled the event. */
export function returnFocus(event: Event): void {
  if (event.defaultPrevented) return;
  event.preventDefault();
  // Something else got the focus on purpose: a new page or another dialog.
  const { activeElement } = document;
  const isFree = activeElement === null || activeElement === document.body;
  if (isFree && document.querySelector("[role=dialog], [role=alertdialog]") === null) {
    returning = true;
    lastFocused?.focus(); // does nothing if it's gone
    returning = false;
  }
}
