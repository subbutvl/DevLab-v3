import { describe, expect, it } from "vitest";
import { makeProject, makeStack } from "@/test/factories";
import { matchScore, MAX_RESULTS, searchPalette } from "./palette";
import type { Project } from "./types";

const NOW = Date.parse("2026-03-10T00:00:00.000Z");

const commands = [
  { id: "settings", label: "Settings", keywords: "preferences options" },
  { id: "rescan", label: "Rescan all", keywords: "scan refresh" },
];

const search = (query: string, projects: Project[]) =>
  searchPalette(query, projects, commands, NOW).map((entry) =>
    entry.kind === "project" ? entry.project.name : `>${entry.command.id}`,
  );

describe("matchScore", () => {
  it("prefers equal, then start, word start, inside, and letters in order", () => {
    const scores = ["api", "api-web", "my-api", "myapi", "a-p-i"].map((text) =>
      matchScore("api", text),
    );
    expect(scores).toEqual([...scores].sort((a, b) => (b ?? 0) - (a ?? 0)));
    expect(new Set(scores).size).toBe(5);
  });

  it("finds a word start after an earlier match inside a word", () => {
    expect(matchScore("app", "myapp-app")).toBe(75);
  });

  it("uses the closest letters, whatever the first match is", () => {
    expect(matchScore("dlb", "dxxxxxxxxxxxxxxxxxxx-dlxb")).toBe(30);
  });

  it("doesn't match missing, unordered or widely spread letters", () => {
    expect(matchScore("xyz", "alpha")).toBeNull();
    expect(matchScore("ba", "ab")).toBeNull();
    expect(matchScore("ab", `a${"-".repeat(20)}b`)).toBeNull();
    expect(matchScore("aaaa", "aaa")).toBeNull();
  });
});

describe("searchPalette", () => {
  it("finds projects by name, package name and tag", () => {
    const projects = [
      makeProject("one", { stacks: [makeStack({ manifestName: "@acme/storefront" })] }),
      makeProject("two", { tags: ["client work"] }),
      makeProject("three"),
    ];
    expect(search("storefront", projects)).toEqual(["one"]);
    expect(search("client", projects)).toEqual(["two"]);
    expect(search("thr", projects)).toEqual(["three"]);
  });

  it("needs every word to match", () => {
    const projects = [makeProject("web-app", { tags: ["acme"] }), makeProject("web-api")];
    expect(search("ACME web", projects)).toEqual(["web-app"]);
  });

  it("ranks recently opened projects higher, but not above better matches", () => {
    const opened = { lastOpenedAt: "2026-03-09T00:00:00.000Z" };
    expect(search("web", [makeProject("web-a"), makeProject("web-b", opened)])).toEqual([
      "web-b",
      "web-a",
    ]);
    expect(search("web", [makeProject("my-cobweb", opened), makeProject("web")])).toEqual([
      "web",
      "my-cobweb",
    ]);
  });

  it("finds commands by label and keywords, above weak project matches", () => {
    expect(search("preferences", [])).toEqual([">settings"]);
    expect(search("settings", [makeProject("s-e-t-t-i-n-g-s")])[0]).toBe(">settings");
  });

  it("suggests recent, pinned and favorite projects before anything is typed", () => {
    const result = search("  ", [
      makeProject("active", { lastActivityAt: "2026-03-09T00:00:00.000Z" }),
      makeProject("favorite", { favorite: true }),
      makeProject("pinned", { pinned: true }),
      makeProject("older", { lastOpenedAt: "2026-01-01T00:00:00.000Z" }),
      makeProject("newer", { lastOpenedAt: "2026-02-01T00:00:00.000Z" }),
    ]);
    expect(result).toEqual([
      "newer",
      "older",
      "pinned",
      "favorite",
      "active",
      ">settings",
      ">rescan",
    ]);
  });

  it("limits the results", () => {
    const many = Array.from({ length: 1_000 }, (_, index) => makeProject(`project-${index}`));
    expect(search("project", many)).toHaveLength(MAX_RESULTS);
    expect(search("", many)).toHaveLength(8 + commands.length);
  });
});
