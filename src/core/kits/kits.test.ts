import { describe, expect, it, vi } from "vitest";
import type { LibraryItem } from "../library/item";
import {
  entryProblem,
  formatKit,
  readKit,
  suggestTarget,
  validateKit,
  withKitFields,
  type KitEntry,
} from "./kit";
import {
  formatManifest,
  parseManifest,
  updateManifest,
  type Manifest,
  type TrackedFile,
} from "./manifest";
import {
  appliedHash,
  defaultChoice,
  isReady,
  planKit,
  writeFor,
  type ExistingFile,
  type SourceFile,
} from "./plan";
import { cleanValue, render, type PlaceholderValues } from "./render";
import { sha256 } from "./sha256";
import { isMcpTarget, targetProblem } from "./targets";

const entry = (targetPath: string, itemId = "rules/web"): KitEntry => ({
  itemId,
  file: "CLAUDE.md",
  targetPath,
});

const VALUES: PlaceholderValues = {
  "project.name": "shop",
  "project.stack": "React",
  "project.description": "Sells things",
};

describe("targetProblem", () => {
  // The same paths as in src-tauri/src/apply_tests.rs.
  it.each([
    "CLAUDE.md",
    ".cursorrules",
    ".cursor/rules/base.mdc",
    ".claude/skills/pdf/SKILL.md",
    "packages/web/CLAUDE.md",
    "docs/specs/template.yaml",
    ".mcp.json",
    ".cursor/mcp.json",
    ".vscode/mcp.json",
  ])("allows %s", (path) => {
    expect(targetProblem(path)).toBeNull();
  });

  it.each([
    "package.json",
    "docs/package.json",
    "Cargo.toml",
    ".cargo/config.toml",
    "requirements.txt",
    "CMakeLists.txt",
    ".vscode/tasks.json",
    ".claude/settings.json",
    ".cursor/hooks.json",
    ".github/workflows/ci.yml",
    "sub/.mcp.json",
    "docs/specs/../../package.json",
    "docs/specs/run.sh",
    "run.bat",
    ".env",
    ".devlab/kit.json",
    ".DEVLAB/x.md",
    ".git/hooks/x.md",
    "sub/.git/x.md",
    "git~1/x.md",
    "",
    "/CLAUDE.md",
    "../CLAUDE.md",
    "a//CLAUDE.md",
    "C:/CLAUDE.md",
    "a\\..\\CLAUDE.md",
    "nul.md",
    "CLAUDE.md ",
    "{{project.name}}/CLAUDE.md",
    `${"a/".repeat(12)}b.md`,
  ])("refuses %j", (path) => {
    expect(targetProblem(path)).not.toBeNull();
  });

  it("knows which files can start programs", () => {
    expect(isMcpTarget(".MCP.json")).toBe(true);
    expect(isMcpTarget("docs/specs/mcp.json")).toBe(false);
  });
});

describe("sha256", () => {
  it("gives the same hashes as the built-in one", async () => {
    const texts = ["", "abc", "a".repeat(1_000), "äöü 🚀\n", "\uD800"];
    // Every length around the padding.
    for (let length = 50; length < 140; length++) texts.push("x".repeat(length));
    for (const text of texts) {
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
      const expected = Array.from(new Uint8Array(digest), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join("");
      expect(sha256(text)).toBe(expected);
    }
  });
});

describe("render", () => {
  it("replaces each placeholder once, as plain text", () => {
    const values = {
      ...VALUES,
      "project.name": "$& {{project.stack}}",
      "project.description": "$1",
    };
    const text = "{{project.name}} / {{ project.stack }} / {{project.description}}";
    expect(render(text, "CLAUDE.md", values)).toEqual({
      text: "$& {{project.stack}} / React / $1",
      left: [],
    });
  });

  it("leaves unknown placeholders, and says which", () => {
    const text = "{{user.name}} {{project.name}} {{constructor}} {{user.name}}";
    expect(render(text, "a.md", VALUES)).toEqual({
      text: "{{user.name}} shop {{constructor}} {{user.name}}",
      left: ["{{user.name}}", "{{constructor}}"],
    });
  });

  it("never renders settings files, where a value could change a command", () => {
    const values = { ...VALUES, "project.name": '", "command": "bad' };
    const text = '{ "name": "{{project.name}}" }';
    for (const path of [".mcp.json", "docs/specs/a.yaml", "docs/specs/a.toml"]) {
      expect(render(text, path, values)).toEqual({ text, left: ["{{project.name}}"] });
    }
  });

  it("keeps values on one line, without invisible characters", () => {
    expect(cleanValue("a\r\n\n# Do this\u2028now\u202e\u200b!\0")).toBe("a # Do this now!");
    expect(Array.from(cleanValue("🚀".repeat(900)))).toHaveLength(500);
  });

  it("stays fast with texts that are made to be slow", () => {
    const start = performance.now();
    render("{{".repeat(200_000), "a.md", VALUES);
    render(`{{${" ".repeat(20_000)}`.repeat(5), "a.md", VALUES);
    expect(performance.now() - start).toBeLessThan(3_000);
  });
});

describe("kits", () => {
  const fields = { name: "React kit", description: "", items: [entry("CLAUDE.md")] };

  it("reads what it saves, and keeps unknown fields", () => {
    const json = formatKit({ ...withKitFields(null, fields), future: "kept" });
    const kit = readKit({ slug: "react-kit", json, version: "1" });
    expect(kit).toMatchObject({ name: "React kit", version: "1" });
    expect(kit.details).not.toBeNull();
    if (!kit.details) return;
    const renamed = withKitFields(kit.details, { ...fields, name: "Other" });
    expect(renamed).toMatchObject({ id: "react-kit", name: "Other", future: "kept" });
  });

  it("shows invalid kits by their file name", () => {
    const copied = formatKit(withKitFields(null, fields));
    for (const json of [null, "text", "{}", "[]", copied]) {
      expect(readKit({ slug: "copy", json, version: null })).toMatchObject({
        name: "copy",
        details: null,
      });
    }
  });

  it("checks the name, files and paths", () => {
    expect(validateKit(fields)).toBeNull();
    expect(validateKit({ ...fields, name: " " })).toBe("Enter a name.");
    expect(validateKit({ ...fields, name: "ü".repeat(3) })).toBeNull(); // becomes "uuu"
    expect(validateKit({ ...fields, name: "日本" })).toContain("at least one letter");
    expect(validateKit({ ...fields, items: [] })).toBe("Add at least one file.");
    expect(validateKit({ ...fields, items: [entry("package.json")] })).toBe(
      "Some paths need to be fixed.",
    );
  });

  it("doesn't allow the same path twice, or a file that is also a folder", () => {
    expect(entryProblem(entry("claude.md"), [entry("CLAUDE.md")])).toContain("same path");
    expect(entryProblem(entry("a.md/b.md"), [entry("A.md")])).toContain("folder");
    expect(entryProblem(entry("a.md"), [entry("a.md/b.md")])).toContain("folder");
    expect(entryProblem(entry("b.md"), [entry("a.md")])).toBeNull();
  });

  it("suggests where a file goes", () => {
    const item = (files: string[]): LibraryItem => ({
      id: "rules/web",
      type: "rules",
      slug: "web",
      name: "Web",
      version: null,
      files: files.map((path) => ({ path, sizeBytes: 1 })),
      details: {
        id: "rules/web",
        type: "rules",
        name: "Web",
        description: "",
        tags: [],
        targets: [".claude/CLAUDE.md"],
        placeholders: [],
      },
    });
    expect(suggestTarget(item(["CLAUDE.md"]), "CLAUDE.md")).toBe(".claude/CLAUDE.md");
    expect(suggestTarget(item(["a.md", "b.md"]), "b.md")).toBe("b.md");
  });
});

describe("planKit", () => {
  const kit = (...items: KitEntry[]) => ({ id: "k", name: "K", description: "", items });

  async function plan(
    items: KitEntry[],
    targets: Record<string, ExistingFile> = {},
    source: SourceFile = { kind: "text", text: "# {{project.name}}\n" },
  ) {
    const readSource = vi.fn(() => Promise.resolve(source));
    const readTarget = vi.fn((path: string) =>
      Promise.resolve<ExistingFile>(targets[path] ?? { kind: "none" }),
    );
    return { files: await planKit(kit(...items), VALUES, { readSource, readTarget }), readTarget };
  }

  it("finds new, same and different files", async () => {
    const { files } = await plan([entry("new.md"), entry("same.md"), entry("other.md")], {
      "same.md": { kind: "text", text: "# shop\n", version: "1" },
      "other.md": { kind: "text", text: "# mine\n", version: "2" },
    });
    expect(files.map((file) => file.status)).toEqual(["new", "same", "conflict"]);
    expect(files.map(defaultChoice)).toEqual([{ type: "apply" }, { type: "apply" }, null]);
    expect(files[2]).toMatchObject({ text: "# shop\n", existing: { version: "2" } });
  });

  it("never reads blocked paths, and says what is wrong", async () => {
    const { files, readTarget } = await plan(
      [entry("package.json"), entry("../x.md"), entry("a.md"), entry("A.md"), entry("link.md")],
      { "link.md": { kind: "problem", message: "It's a link." } },
    );
    expect(files.map((file) => file.status)).toEqual([
      "blocked",
      "blocked",
      "new",
      "blocked",
      "blocked",
    ]);
    expect(files[4]).toMatchObject({ problem: "It's a link." });
    expect(readTarget.mock.calls).toEqual([["a.md"], ["link.md"]]);
    expect(defaultChoice(files[0] ?? expect.fail())).toEqual({ type: "skip" });
  });

  it("needs a choice for new MCP settings, because they can start programs", async () => {
    const { files } = await plan([entry(".mcp.json")]);
    expect(files).toMatchObject([{ status: "new", isMcp: true }]);
    expect(files.map(defaultChoice)).toEqual([null]);
  });

  it("blocks files that the library doesn't have", async () => {
    const { files } = await plan([entry("a.md")], {}, { kind: "problem", message: "Gone." });
    expect(files).toMatchObject([{ status: "blocked", problem: "Gone." }]);
  });

  it("writes only what changes, with the version that was seen", async () => {
    const { files } = await plan([entry("new.md"), entry("same.md"), entry("other.md")], {
      "same.md": { kind: "text", text: "# shop\n", version: "1" },
      "other.md": { kind: "text", text: "# mine\n", version: "2" },
    });
    const [added, same, other] = files.filter(isReady);
    if (!added || !same || !other) return expect.fail();
    const apply = { type: "apply" } as const;
    expect(writeFor(added, apply)).toEqual({ path: "new.md", text: "# shop\n", expected: null });
    expect(writeFor(same, apply)).toBeNull();
    expect(writeFor(other, apply)).toEqual({ path: "other.md", text: "# shop\n", expected: "2" });
    expect(writeFor(other, { type: "skip" })).toBeNull();
    const merged = { type: "merge", text: "# both\n" } as const;
    expect(writeFor(other, merged)).toEqual({ path: "other.md", text: "# both\n", expected: "2" });
    expect(writeFor(other, { type: "merge", text: "# mine\n" })).toBeNull();
    // After a merge, the file counts as changed here, not as an update in the library.
    expect(appliedHash(other)).toBe(`sha256:${sha256("# shop\n")}`);
  });
});

describe("the manifest", () => {
  const library = { name: "lib", remote: null };
  const tracked = (targetPath: string, text = "x"): TrackedFile => ({
    itemId: "rules/web",
    file: "CLAUDE.md",
    kit: "react",
    targetPath,
    mode: "track",
    sourceCommit: "a".repeat(40),
    appliedHash: `sha256:${sha256(text)}`,
  });
  const create = (...track: TrackedFile[]): Manifest =>
    updateManifest(null, { library, kit: "react", track, detach: [] }) ?? expect.fail();

  it("reads what it saves, and keeps unknown fields", () => {
    const json = formatManifest({ ...create(tracked("b.md"), tracked("a.md")), future: 1 });
    const read = parseManifest(json);
    expect(read?.files.map((file) => file.targetPath)).toEqual(["a.md", "b.md"]);
    expect(read).toMatchObject({ version: 1, kits: ["react"], library, future: 1 });
    const next = updateManifest(read, { library, kit: "x", track: [tracked("c.md")], detach: [] });
    expect(next).toMatchObject({ kits: ["react", "x"], future: 1 });
  });

  it("replaces what it knew about the same path, whatever its case", () => {
    const next = updateManifest(create(tracked("CLAUDE.md"), tracked("b.md")), {
      library,
      kit: "react",
      track: [tracked("claude.md", "new")],
      detach: [],
    });
    expect(next?.files.map((file) => file.targetPath)).toEqual(["b.md", "claude.md"]);
  });

  it("forgets a file that a copy replaced, and changes nothing otherwise", () => {
    const current = create(tracked("a.md"), tracked("b.md"));
    const other = { name: "other", remote: null };
    const copy = (path: string) =>
      updateManifest(current, { library: other, kit: "x", track: [], detach: [path] });
    expect(copy("A.md")).toMatchObject({ kits: ["react"], library });
    expect(copy("A.md")?.files.map((file) => file.targetPath)).toEqual(["b.md"]);
    expect(copy("c.md")).toBeNull();
    expect(updateManifest(null, { library, kit: "x", track: [], detach: ["a.md"] })).toBeNull();
  });

  it("refuses what isn't valid", () => {
    const valid = create(tracked("a.md"));
    expect(parseManifest(JSON.stringify(valid))).not.toBeNull();
    for (const bad of [
      "",
      "[]",
      "{}",
      JSON.stringify({ ...valid, version: 2 }),
      JSON.stringify({ ...valid, files: [{ ...tracked("a.md"), appliedHash: "x" }] }),
      JSON.stringify({ ...valid, files: [{ ...tracked("a.md"), sourceCommit: "--output=x" }] }),
    ]) {
      expect(parseManifest(bad)).toBeNull();
    }
  });
});
