import { describe, expect, it } from "vitest";
import { makeProject as project, makeStack as stack } from "@/test/factories";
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
} from "./view";

const names = (projects: Project[]) => projects.map((p) => p.name);
const none = { search: "", stacks: [], frameworks: [] };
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
    project("shop", { stacks: [stack({ manifestName: "@acme/store" })], notes: "Client demo" }),
    project("api", { stacks: [stack({ stack: "dotnet", framework: "ASP.NET Core" })] }),
    project("desk", { stacks: [stack({ stack: "tauri", framework: "Tauri" }), stack()] }),
    project("docs", { stacks: [], primaryStack: null }),
  ];

  it.each([
    ["SHOP", ["shop"]],
    ["@acme", ["shop"]],
    ["code/api", ["api"]],
    ["demo", ["shop"]],
    ["  code   desk ", ["desk"]],
    ["nothing", []],
  ])("searches name, manifest, path and notes: %j", (search, expected) => {
    expect(names(filterProjects(list, { ...none, search }))).toEqual(expected);
  });

  it("matches any stack of a project, including projects without one", () => {
    expect(names(filterProjects(list, { ...none, stacks: ["node"] }))).toEqual(["shop", "desk"]);
    expect(names(filterProjects(list, { ...none, stacks: ["dotnet", OTHER_STACK] }))).toEqual([
      "api",
      "docs",
    ]);
  });

  it("combines different filters", () => {
    expect(
      names(filterProjects(list, { search: "desk", stacks: ["tauri"], frameworks: ["React"] })),
    ).toEqual(["desk"]);
    expect(filterProjects(list, { ...none, stacks: ["dotnet"], frameworks: ["React"] })).toEqual(
      [],
    );
  });
});

describe("sortProjects", () => {
  it("sorts newest first by default, with unknown dates last both ways", () => {
    const list = [
      project("unknown", { dirModifiedAt: null }),
      project("old"),
      project("new", { dirModifiedAt: "2026-05-01T00:00:00.000Z" }),
    ];
    expect(names(sortProjects(list, DEFAULT_PROJECT_VIEW.sort, workspaces))).toEqual([
      "new",
      "old",
      "unknown",
    ]);
    expect(names(sortProjects(list, { key: "modified", desc: false }, workspaces))).toEqual([
      "old",
      "new",
      "unknown",
    ]);
  });

  it.each([
    [false, ["m", "a", "z"]],
    [true, ["m", "z", "a"]],
  ])("keeps pinned projects on top (desc: %s)", (desc, expected) => {
    const list = [project("a"), project("m", { pinned: true }), project("z")];
    expect(names(sortProjects(list, { key: "name", desc }, workspaces))).toEqual(expected);
  });

  it("sorts names naturally and workspaces by name, not id", () => {
    const numbered = [project("app10"), project("App2")];
    expect(names(sortProjects(numbered, { key: "name", desc: false }, workspaces))).toEqual([
      "App2",
      "app10",
    ]);
    const mixed = [project("a"), project("b", { workspaceId: "w2" })];
    expect(names(sortProjects(mixed, { key: "workspace", desc: false }, workspaces))).toEqual([
      "b",
      "a",
    ]);
  });

  it("doesn't change its input", () => {
    const list = [project("b"), project("a")];
    sortProjects(list, { key: "name", desc: false }, workspaces);
    expect(names(list)).toEqual(["b", "a"]);
  });
});

describe("filterOptions", () => {
  it("counts each project once per value", () => {
    const list = [project("a", { stacks: [stack(), stack()] }), project("b", { stacks: [] })];
    expect(filterOptions(list)).toEqual({
      stacks: [
        { value: "node", count: 1 },
        { value: OTHER_STACK, count: 1 },
      ],
      frameworks: [{ value: "React", count: 1 }],
    });
  });
});

describe("projectViewSchema", () => {
  it("falls back field by field", () => {
    expect(projectViewSchema.parse({ stacks: ["node"], sort: { key: "bogus" } })).toEqual({
      ...DEFAULT_PROJECT_VIEW,
      stacks: ["node"],
    });
  });
});
