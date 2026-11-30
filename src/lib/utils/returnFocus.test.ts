import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isReturningFocus, returnFocus } from "./returnFocus";

const get = (id: string): HTMLElement => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`no #${id}`);
  return element;
};

/** Like WebKit on macOS: the click doesn't move the focus to the button. */
const press = (id: string) => {
  get(id).dispatchEvent(new Event("pointerdown", { bubbles: true }));
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
};

function closeDialog(): Event {
  document.querySelector("[role=dialog]")?.remove();
  const event = new Event("close", { cancelable: true });
  returnFocus(event);
  return event;
}

const openDialog = () => {
  document.body.insertAdjacentHTML(
    "beforeend",
    '<div id="overlay"></div><div role="dialog"><button id="inside">Inside</button></div>',
  );
};

describe("returnFocus", () => {
  beforeEach(() => {
    document.body.innerHTML =
      '<button id="old">Old</button><button id="add"><span id="icon">+</span></button><p id="text">Text</p>';
  });
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("returns to a clicked button that never got the focus", () => {
    get("old").focus();
    press("icon"); // inside the button
    openDialog();
    get("inside").focus();
    press("inside");
    expect(closeDialog().defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(get("add"));
  });

  it("returns to what had the focus, also after a click outside the dialog", () => {
    get("old").focus();
    openDialog();
    get("inside").focus();
    press("overlay");
    closeDialog();
    expect(document.activeElement).toBe(get("old"));
  });

  it("doesn't jump back to something old after a click on plain text", () => {
    get("old").focus();
    press("text");
    openDialog();
    closeDialog();
    expect(document.activeElement).toBe(document.body);
  });

  it("leaves the focus alone if it's somewhere else on purpose, or handled", () => {
    get("add").focus();
    openDialog();
    get("old").focus(); // like a new page
    closeDialog();
    expect(document.activeElement).toBe(get("old"));

    get("old").blur();
    const handled = new Event("close", { cancelable: true });
    handled.preventDefault();
    returnFocus(handled);
    expect(document.activeElement).toBe(document.body);
  });

  it("says when it moves the focus, so that tooltips stay closed", () => {
    const seen: boolean[] = [];
    get("add").addEventListener("focus", () => seen.push(isReturningFocus()));
    get("add").focus();
    get("add").blur();
    closeDialog();
    expect(seen).toEqual([false, true]);
    expect(isReturningFocus()).toBe(false);
  });
});
