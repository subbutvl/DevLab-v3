import { describe, expect, it } from "vitest";
import { nextSort } from "./sorting";

describe("sorting by column", () => {
  const startsDescending = (value: string) => value !== "name";
  it("flips the same column, and starts a new one its own way", () => {
    const size = { sort: "size", descending: true };
    expect(nextSort(size, "size", startsDescending)).toEqual({ sort: "size", descending: false });
    expect(nextSort(size, "name", startsDescending)).toEqual({ sort: "name", descending: false });
    expect(nextSort({ sort: "name", descending: false }, "size", startsDescending)).toEqual(size);
  });
});
