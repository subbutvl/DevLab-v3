import { describe, expect, it } from "vitest";
import {
  formatBytes,
  formatDateTime,
  formatDuration,
  formatRelativeTime,
  pluralize,
} from "./format";

const NOW = new Date("2026-03-10T12:00:00.000Z");
const ago = (seconds: number) => new Date(NOW.getTime() - seconds * 1000).toISOString();

describe("formatRelativeTime", () => {
  it.each([
    [10, "just now"],
    [90, "1m ago"],
    [3 * 3600, "3h ago"],
    [4 * 86_400, "4d ago"],
    [65 * 86_400, "2mo ago"],
    [800 * 86_400, "2y ago"],
  ])("%i seconds → %s", (seconds, label) => {
    expect(formatRelativeTime(ago(seconds), NOW)).toBe(label);
  });

  it("shows a dash for missing or invalid dates", () => {
    expect(formatRelativeTime(null, NOW)).toBe("—");
    expect(formatRelativeTime("nope", NOW)).toBe("—");
    expect(formatDateTime(null)).toBe("—");
  });
});

describe("pluralize", () => {
  it("picks the right form", () => {
    expect(pluralize(1, "project")).toBe("1 project");
    expect(pluralize(3, "project")).toBe("3 projects");
    expect(pluralize(0, "entry", "entries")).toBe("0 entries");
  });
});

describe("formatBytes", () => {
  it.each([
    [0, "0 B"],
    [1023, "1023 B"],
    [1536, "1.5 KB"],
    [10 * 1024, "10 KB"],
    [5 * 1024 * 1024, "5.0 MB"],
    [3000 * 1024 ** 3, "3000 GB"],
  ])("formats %d as %s", (bytes, text) => {
    expect(formatBytes(bytes)).toBe(text);
  });
});

describe("formatDuration", () => {
  it("uses milliseconds, seconds, then minutes", () => {
    expect(formatDuration(850)).toBe("850 ms");
    expect(formatDuration(42_400)).toBe("42 s");
    expect(formatDuration(120_000)).toBe("2 min");
    expect(formatDuration(185_000)).toBe("3 min 5 s");
  });
});
