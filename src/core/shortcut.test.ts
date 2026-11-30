import { describe, expect, it } from "vitest";
import { formatShortcut, readShortcut, type KeyPress } from "./shortcut";

const press = (code: string, ...modifiers: ("ctrl" | "alt" | "shift" | "meta")[]): KeyPress => ({
  code,
  ctrlKey: modifiers.includes("ctrl"),
  altKey: modifiers.includes("alt"),
  shiftKey: modifiers.includes("shift"),
  metaKey: modifiers.includes("meta"),
});

describe("readShortcut", () => {
  it("needs two modifiers, so it can't replace Ctrl+C", () => {
    for (const bad of [press("KeyC"), press("KeyC", "ctrl"), press("KeyV", "meta"), press("F5")]) {
      expect(readShortcut(bad).kind, bad.code).toBe("problem");
    }
    expect(readShortcut(press("Space", "shift", "ctrl"))).toEqual({
      kind: "shortcut",
      shortcut: "Control+Shift+Space",
    });
    expect(readShortcut(press("Digit1", "meta", "alt"))).toEqual({
      kind: "shortcut",
      shortcut: "Alt+Super+Digit1",
    });
  });

  it("waits for a key after the modifiers", () => {
    for (const code of ["ControlLeft", "AltRight", "ShiftLeft", "MetaLeft", "OSLeft"]) {
      expect(readShortcut(press(code, "ctrl", "shift")).kind, code).toBe("waiting");
    }
  });

  it("refuses other keys", () => {
    for (const code of ["", "Escape", "Tab", "Enter", "CapsLock", "F13", "Keya", "toString"]) {
      expect(readShortcut(press(code, "ctrl", "shift")).kind, code).toBe("problem");
    }
  });
});

describe("formatShortcut", () => {
  it("uses each system's names", () => {
    expect(formatShortcut("Control+Shift+KeyD", false)).toBe("Ctrl+Shift+D");
    expect(formatShortcut("Alt+Super+ArrowUp", false)).toBe("Alt+Win+↑");
    expect(formatShortcut("Control+Alt+Shift+Super+Digit1", true)).toBe("⌃⌥⇧⌘1");
    expect(formatShortcut("Control+Shift+Unknown", false)).toBe("Ctrl+Shift+Unknown");
  });
});
