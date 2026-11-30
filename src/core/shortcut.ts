/** The global shortcut (SPEC-phase-2.md §8). Rust checks it again (src-tauri/src/desktop.rs). */

/** The parts of a keyboard event that matter. `code` is the key's place, not its letter. */
export interface KeyPress {
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}

/** Key codes and how they are shown. The same list as in the test in desktop.rs. */
const OTHER_KEYS: Readonly<Record<string, string>> = {
  Space: "Space",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Home: "Home",
  End: "End",
  PageUp: "Page Up",
  PageDown: "Page Down",
  Insert: "Insert",
  Delete: "Delete",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Backquote: "`",
};

const MODIFIER_CODE = /^(Control|Alt|Shift|Meta|OS)(Left|Right)?$/;
const LETTER_OR_DIGIT = /^(?:Key([A-Z])|Digit([0-9]))$/;
const FUNCTION_KEY = /^F([1-9]|1[0-2])$/;

/** How a key is shown, or null if it can't be used. */
function keyLabel(code: string): string | null {
  const match = LETTER_OR_DIGIT.exec(code);
  if (match) return match[1] ?? match[2] ?? null;
  if (FUNCTION_KEY.test(code)) return code;
  return Object.hasOwn(OTHER_KEYS, code) ? (OTHER_KEYS[code] ?? null) : null;
}

export type RecordedKey =
  /** Only modifiers so far. */
  | { kind: "waiting" }
  | { kind: "problem"; message: string }
  | { kind: "shortcut"; shortcut: string };

/** Reads a key press while a shortcut is being recorded. */
export function readShortcut(press: KeyPress): RecordedKey {
  if (MODIFIER_CODE.test(press.code)) return { kind: "waiting" };
  if (keyLabel(press.code) === null) {
    return { kind: "problem", message: "This key can't be used. Try another one." };
  }
  const modifiers = [
    press.ctrlKey ? "Control" : "",
    press.altKey ? "Alt" : "",
    press.shiftKey ? "Shift" : "",
    press.metaKey ? "Super" : "",
  ].filter((modifier) => modifier !== "");
  if (modifiers.length < 2) {
    return {
      kind: "problem",
      message: "Hold at least two of Ctrl, Alt, Shift and Cmd or Win.",
    };
  }
  return { kind: "shortcut", shortcut: [...modifiers, press.code].join("+") };
}

/** "Control+Shift+KeyD" as "Ctrl+Shift+D", or as "⌃⇧D" on macOS. */
export function formatShortcut(shortcut: string, isMac: boolean): string {
  const names: Record<string, string> = isMac
    ? { Control: "⌃", Alt: "⌥", Shift: "⇧", Super: "⌘" }
    : { Control: "Ctrl", Alt: "Alt", Shift: "Shift", Super: "Win" };
  return shortcut
    .split("+")
    .map((part) => names[part] ?? keyLabel(part) ?? part)
    .join(isMac ? "" : "+");
}
