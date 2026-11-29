import { describe, expect, it } from "vitest";
import { mapLimit } from "./utils/mapLimit";
import { basename, joinPath, normalizeRel, relDirname, relJoin } from "./paths";

describe("paths", () => {
  it("joins with the separator of the absolute path", () => {
    expect(joinPath("C:\\code\\app", "src-tauri/Cargo.toml")).toBe(
      "C:\\code\\app\\src-tauri\\Cargo.toml",
    );
    expect(joinPath("/code/app/", "a/b")).toBe("/code/app/a/b");
    expect(joinPath("/code/app", "")).toBe("/code/app");
  });

  it("splits names and folders", () => {
    expect(basename("C:\\code\\app\\")).toBe("app");
    expect(basename("/code/app")).toBe("app");
    expect(relDirname("a/b/c.json")).toBe("a/b");
    expect(relDirname("c.json")).toBe("");
    expect(relJoin("", "x", "")).toBe("x");
  });

  it("normalizes relative paths and refuses escapes", () => {
    expect(normalizeRel("src\\.\\Api\\..\\Web\\Web.csproj")).toBe("src/Web/Web.csproj");
    expect(normalizeRel("../outside")).toBeNull();
    expect(normalizeRel("/abs")).toBeNull();
    expect(normalizeRel("C:/abs")).toBeNull();
  });
});

describe("mapLimit", () => {
  it("never runs more than the limit at once", async () => {
    let running = 0;
    let peak = 0;
    const results = await mapLimit([1, 2, 3, 4, 5], 2, async (n) => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
      return n * 10;
    });
    expect(results).toEqual([10, 20, 30, 40, 50]);
    expect(peak).toBe(2);
  });

  it("handles an empty list", async () => {
    expect(await mapLimit([], 4, () => Promise.resolve(1))).toEqual([]);
  });
});
