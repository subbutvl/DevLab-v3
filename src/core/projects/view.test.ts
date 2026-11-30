import { describe, expect, it } from "vitest";
import { makeGit, makeProject as project, makeStack as stack } from "@/test/factories";
import { PROJECT_STATUSES } from "../activity/status";
import type { Project } from "../types";
import {
  ALL_PROJECTS,
  DEFAULT_PROJECT_VIEW,
  filterOptions,
  filterProjects,
  OTHER_STACK,
  projectsInScope,
  projectViewSchema,
  sortProjects,
  type StatusOf,
} from "./view";

const names = (projects: Project[]) => projects.map((p) => p.name);
const none = {
  search: "",
  stacks: [],
  frameworks: [],
  statuses: [],
  dirtyOnly: false,
  favoritesOnly: false,
};
/** The notes stand in for the status. */
const statusOf: StatusOf = ({ notes }) => PROJECT_STATUSES.find((s) => s === notes) ?? null;
const workspaces = new Map([
  ["w1", "Work"],
  ["w2", "Home"],
]);

describe("projectsInScope", () => {
  it("returns everything or one workspace", () => {
    const list = [project("a"), project("b", { workspaceId: "w2" })];
    expect(names(projectsInScope(list, ALL_PROJECTS))).toEqual(["a", "b"]);
    expect(names(projectsInScope(list, "w2"))).toEqual(["b"]);
  });
});

describe("filterProjects", () => {
  const list = [
    project("shop", {
      stacks: [stack({ manifestName: "@acme/store" })],
      notes: "Client demo",
      tags: ["urgent"],
    }),
    project("api", { stacks: [stack({ stack: "dotnet", framework: "ASP.NET Core" })] }),
    project("desk", { stacks: [stack({ stack: "tauri", framework: "Tauri" }), stack()] }),
    project("docs", { stacks: [], primaryStack: null }),
  ];

  it.each([
    ["SHOP", ["shop"]],
    ["@acme", ["shop"]],
    ["code/api", ["api"]],
    ["demo", ["shop"]],
    ["URGENT", ["shop"]],
    ["  code   desk ", ["desk"]],
    ["nothing", []],
  ])("searches name, manifest, path, tags and notes: %j", (search, expected) => {
    expect(names(filterProjects(list, { ...none, search }, statusOf))).toEqual(expected);
  });

  it("matches any stack of a project, including projects without one", () => {
    expect(names(filterProjects(list, { ...none, stacks: ["node"] }, statusOf))).toEqual([
      "shop",
      "desk",
    ]);
    expect(
      names(filterProjects(list, { ...none, stacks: ["dotnet", OTHER_STACK] }, statusOf)),
    ).toEqual(["api", "docs"]);
  });

  it("filters by status; an unknown status matches none", () => {
    const list = [
      project("a", { notes: "active" }),
      project("s", { notes: "stale" }),
      project("x"),
    ];
    const shown = (statuses: ("active" | "stale")[]) =>
      names(filterProjects(list, { ...none, statuses }, statusOf));
    expect(shown([])).toEqual(["a", "s", "x"]);
    expect(shown(["stale"])).toEqual(["s"]);
    expect(shown(["active", "stale"])).toEqual(["a", "s"]);
  });

  it("finds uncommitted changes, including new files", () => {
    const list = [
      project("changed", { git: makeGit({ dirtyCount: 1 }) }),
      project("new-files", { git: makeGit({ untrackedCount: 1 }) }),
      project("clean", { git: makeGit() }),
      project("no-repo"),
    ];
    expect(names(filterProjects(list, { ...none, dirtyOnly: true }, statusOf))).toEqual([
      "changed",
      "new-files",
    ]);
  });

  it("finds favorites", () => {
    const list = [project("a", { favorite: true }), project("b")];
    expect(names(filterProjects(list, { ...none, favoritesOnly: true }, statusOf))).toEqual(["a"]);
  });

  it("combines different filters", () => {
    expect(
      names(
        filterProjects(
          list,
          { ...none, search: "desk", stacks: ["tauri"], frameworks: ["React"] },
          statusOf,
        ),
      ),
    ).toEqual(["desk"]);
    expect(
      filterProjects(list, { ...none, stacks: ["dotnet"], frameworks: ["React"] }, statusOf),
    ).toEqual([]);
  });
});

describe("sortProjects", () => {
  it("sorts newest first by default, with unknown dates last both ways", () => {
    const list = [
      project("unknown", { lastActivityAt: null }),
      project("old", { lastActivityAt: "2026-01-01T00:00:00.000Z" }),
      project("new", { lastActivityAt: "2026-05-01T00:00:00.000Z" }),
    ];
    expect(names(sortProjects(list, DEFAULT_PROJECT_VIEW.sort, workspaces, statusOf))).toEqual([
      "new",
      "old",
      "unknown",
    ]);
    expect(
      names(sortProjects(list, { key: "activity", desc: false }, workspaces, statusOf)),
    ).toEqual(["old", "new", "unknown"]);
  });

  it.each([
    [false, ["m", "a", "z"]],
    [true, ["m", "z", "a"]],
  ])("keeps pinned projects on top (desc: %s)", (desc, expected) => {
    const list = [project("a"), project("m", { pinned: true }), project("z")];
    expect(names(sortProjects(list, { key: "name", desc }, workspaces, statusOf))).toEqual(
      expected,
    );
  });

  it("sorts names naturally and workspaces by name, not id", () => {
    const numbered = [project("app10"), project("App2")];
    expect(
      names(sortProjects(numbered, { key: "name", desc: false }, workspaces, statusOf)),
    ).toEqual(["App2", "app10"]);
    const mixed = [project("a"), project("b", { workspaceId: "w2" })];
    expect(
      names(sortProjects(mixed, { key: "workspace", desc: false }, workspaces, statusOf)),
    ).toEqual(["b", "a"]);
  });

  it("sorts by status from most to least active, with unknown ones last", () => {
    const list = ["stale", "", "recent", "active"].map((notes) => project(notes || "?", { notes }));
    const sorted = (desc: boolean) =>
      names(sortProjects(list, { key: "status", desc }, workspaces, statusOf));
    expect(sorted(false)).toEqual(["active", "recent", "stale", "?"]);
    expect(sorted(true)).toEqual(["stale", "recent", "active", "?"]);
  });

  it("doesn't change its input", () => {
    const list = [project("b"), project("a")];
    sortProjects(list, { key: "name", desc: false }, workspaces, statusOf);
    expect(names(list)).toEqual(["b", "a"]);
  });
});

describe("filterOptions", () => {
  it("counts each project once per value", () => {
    const list = [project("a", { stacks: [stack(), stack()] }), project("b", { stacks: [] })];
    expect(filterOptions(list, statusOf)).toEqual({
      stacks: [
        { value: "node", count: 1 },
        { value: OTHER_STACK, count: 1 },
      ],
      frameworks: [{ value: "React", count: 1 }],
      statuses: [],
    });
  });

  it("lists the statuses in use, from most to least active", () => {
    const list = ["stale", "active", "stale", ""].map((notes, i) => project(String(i), { notes }));
    expect(filterOptions(list, statusOf).statuses).toEqual([
      { value: "active", count: 1 },
      { value: "stale", count: 2 },
    ]);
  });
});

describe("projectViewSchema", () => {
  it("keeps old views: renames a column and hides the new Tags column", () => {
    const saved = {
      sort: { key: "modified", desc: false },
      hiddenColumns: ["modified", "stacks"],
      stacks: ["node"],
      frameworks: [],
    };
    expect(projectViewSchema.parse(saved)).toEqual({
      sort: { key: "activity", desc: false },
      hiddenColumns: ["activity", "stacks", "tags"],
      stacks: ["node"],
      frameworks: [],
      statuses: [],
      dirtyOnly: false,
      favoritesOnly: false,
    });
  });

  it("keeps the Tags column once it's shown", () => {
    const view = { ...DEFAULT_PROJECT_VIEW, hiddenColumns: [] };
    expect(projectViewSchema.parse(view)).toEqual(view);
  });

  it("falls back field by field", () => {
    expect(projectViewSchema.parse({ stacks: ["node"], sort: { key: "bogus" } })).toEqual({
      ...DEFAULT_PROJECT_VIEW,
      stacks: ["node"],
    });
  });
});
