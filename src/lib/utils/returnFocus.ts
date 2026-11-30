/**
 * Returns the focus when a dialog closes. Radix only returns it to the dialog's trigger
 * button, but ours are opened by code, menus and shortcuts, so they have none. The menu
 * that opened a dialog is gone by then, so this remembers what was used before it.
 */

const LAYERS = "[role=dialog], [role=alertdialog], [role=menu], [role=listbox]";
const CONTROLS = "button, a, input, select, textarea, [tabindex], [contenteditable=true]";

/** The last control that was focused or clicked outside dialogs and menus. */
let lastUsed: HTMLElement | null = null;

if (typeof document !== "undefined") {
  document.addEventListener("focusin", ({ target }) => {
    // Radix puts invisible focus guards around its layers.
    const isGuard = target instanceof Element && target.hasAttribute("data-radix-focus-guard");
    if (target instanceof HTMLElement && !isGuard && !target.closest(LAYERS)) {
      lastUsed = target;
    }
  });

  // On macOS, WebKit doesn't focus a button when it's clicked. A click next to the controls
  // forgets the last one, so the focus can't jump back to something old. While a layer is
  // open, clicks don't count: they are in it, or close it.
  document.addEventListener(
    "pointerdown",
    ({ target }) => {
      if (!(target instanceof Element) || document.querySelector(LAYERS) !== null) return;
      const control = target.closest(CONTROLS);
      lastUsed = control instanceof HTMLElement ? control : null;
    },
    { capture: true }, // before anything can stop the event or open a layer
  );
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
    lastUsed?.focus(); // does nothing if it's gone
    returning = false;
  }
}
