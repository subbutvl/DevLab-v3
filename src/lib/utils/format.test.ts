import { describe, expect, it } from "vitest";
import { formatDateTime, formatRelativeTime, pluralize } from "./format";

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
