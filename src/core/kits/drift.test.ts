import { describe, expect, it, vi } from "vitest";
import { applyKit, previewKit, type ApplyIO } from "./apply";
import {
  canUpdate,
  checkDrift,
  detachFile,
  driftState,
  hashOf,
  isSameLibrary,
  readTracked,
  updateKit,
  type DriftFile,
} from "./drift";
import {
  formatManifest,
  MANIFEST_PATH,
  parseManifest,
  type Manifest,
  type TrackedFile,
} from "./manifest";
import type { Choice } from "./plan";

const VALUES = { "project.name": "shop", "project.stack": "React", "project.description": "" };
const LIBRARY = { name: "lib", remote: null };

const tracked = (targetPath: string, applied: string, kit = "web"): TrackedFile => ({
  itemId: "rules/web",
  file: targetPath,
  kit,
  targetPath,
  mode: "track",
  sourceCommit: null,
  appliedHash: hashOf(applied),
});

const manifestOf = (...files: TrackedFile[]): Manifest => ({
  version: 1,
  library: LIBRARY,
  kits: ["web"],
  files,
});

/** A library and a project in memory, by path. Versions are the texts themselves. */
function setup(library: Record<string, string>, project: Record<string, string>) {
  const files = new Map(Object.entries(project));
  const sources = new Map(Object.entries(library));
  const io = {
    readSource: vi.fn<ApplyIO["readSource"]>(({ file }) => {
      const text = sources.get(file);
      return Promise.resolve(
        text === undefined
          ? { kind: "problem", message: "Not in the library." }
          : { kind: "text", text },
      );
    }),
    readTarget: vi.fn<ApplyIO["readTarget"]>((path) => {
      const text = files.get(path);
      return Promise.resolve(
        text === undefined ? { kind: "none" } : { kind: "text", text, version: text },
      );
    }),
    getSources: (paths: string[]) => Promise.resolve(paths.map(() => null)),
    writeFiles: (writes: { path: string; text: string }[]) => {
      for (const { path, text } of writes) files.set(path, text);
      return Promise.resolve({ written: writes.map(({ path }) => path), failed: null });
    },
    saveManifest: (text: string, expected: string | null) => {
      if ((files.get(MANIFEST_PATH) ?? null) !== expected) throw new Error("Changed.");
      files.set(MANIFEST_PATH, text);
      return Promise.resolve();
    },
  } satisfies ApplyIO;
  return { io, files, sources };
}

describe("driftState", () => {
  it.each([
    ["a", "a", "a", "in-sync"],
    ["a", "a", "b", "update-available"],
    ["a", "b", "a", "local-changes"],
    ["a", "b", "c", "diverged"],
    ["a", "b", "b", "in-sync"],
    ["a", null, "a", "missing"],
    ["a", null, "b", "missing"],
  ])("applied %s, local %s, library %s: %s", (applied, local, library, state) => {
    expect(driftState({ applied, local, library })).toBe(state);
  });
});

describe("checkDrift", () => {
  it("finds every state, with this project's placeholders", async () => {
    const { io } = setup(
      {
        "same.md": "# {{project.name}}\n",
        "update.md": "new\n",
        "local.md": "base\n",
        "both.md": "new\n",
        "missing.md": "base\n",
      },
      { "same.md": "# shop\n", "update.md": "base\n", "local.md": "mine\n", "both.md": "mine\n" },
    );
    const manifest = manifestOf(
      tracked("same.md", "# shop\n"),
      ...["update.md", "local.md", "both.md", "missing.md", "gone.md"].map((path) =>
        tracked(path, "base\n"),
      ),
    );
    const found = await checkDrift(manifest, LIBRARY, VALUES, io);
    expect(found.map(({ state }) => state)).toEqual([
      "in-sync",
      "update-available",
      "local-changes",
      "diverged",
      "missing",
      "unknown",
    ]);
    expect(found[5]?.problem).toBe("Not in the library.");
    expect(found.map(canUpdate)).toEqual([false, true, false, true, true, false]);
    expect(updateKit(found).items.map(({ targetPath }) => targetPath)).toEqual([
      "update.md",
      "both.md",
      "missing.md",
    ]);
  });

  it("shows an update if the project's name changed", async () => {
    const { io } = setup({ "a.md": "# {{project.name}}\n" }, { "a.md": "# old\n" });
    const found = await checkDrift(manifestOf(tracked("a.md", "# old\n")), LIBRARY, VALUES, io);
    expect(found[0]?.state).toBe("update-available");
  });

  it("never reads paths that a kit can't write", async () => {
    const { io } = setup({}, {});
    const bad = ["package.json", ".env", "../secret.md", ".git/config", ".devlab/kit.json"];
    const manifest = manifestOf(...bad.map((path) => tracked(path, "x")));
    const found = await checkDrift(manifest, LIBRARY, VALUES, io);
    expect(found.every(({ state, problem }) => state === "unknown" && problem !== null)).toBe(true);
    expect(updateKit(found).items).toEqual([]);
    await readTracked(tracked(".env", "x"), VALUES, io);
    expect(io.readSource).not.toHaveBeenCalled();
    expect(io.readTarget).not.toHaveBeenCalled();
  });

  it("doesn't compare with another library, or without one", async () => {
    const { io } = setup({ "a.md": "new\n" }, { "a.md": "base\n" });
    const manifest = manifestOf(tracked("a.md", "base\n"));
    for (const library of [null, { name: "other", remote: null }]) {
      const found = await checkDrift(manifest, library, VALUES, io);
      expect(found[0]?.state).toBe("unknown");
      expect(found.some(canUpdate)).toBe(false);
    }
    expect(io.readSource).not.toHaveBeenCalled();
  });

  it("knows the same library after its remote was set", () => {
    const [none, one, two] = [null, "https://a/x.git", "https://b/x.git"].map((remote) => ({
      name: "lib",
      remote,
    }));
    if (!none || !one || !two) return expect.fail();
    expect(isSameLibrary(none, one)).toBe(true);
    expect(isSameLibrary(one, one)).toBe(true);
    expect(isSameLibrary(one, two)).toBe(false);
    expect(isSameLibrary(one, { ...one, name: "other" })).toBe(false);
  });

  it("stops reading when it's cancelled", async () => {
    const { io } = setup({}, {});
    const manifest = manifestOf(
      ...Array.from({ length: 20 }, (_, i) => tracked(`${String(i)}.md`, "x")),
    );
    await checkDrift(manifest, LIBRARY, VALUES, io, () => true);
    expect(io.readTarget).not.toHaveBeenCalled();
  });
});

describe("updating", () => {
  /** Applies the updates with the same choice for every file. */
  async function update(state: ReturnType<typeof setup>, choice: Choice): Promise<DriftFile[]> {
    const read = () => parseManifest(state.files.get(MANIFEST_PATH) ?? "") ?? expect.fail();
    const manifest = read();
    const kit = updateKit(await checkDrift(manifest, LIBRARY, VALUES, state.io));
    const preview = await previewKit(kit, VALUES, state.io);
    const kitOf = (path: string) =>
      manifest.files.find((file) => file.targetPath === path)?.kit ?? "";
    const choices = preview.files.map(() => choice);
    const request = { kit, kitOf, library: LIBRARY, values: VALUES, preview, choices };
    await applyKit({ ...request, mode: "track" }, state.io);
    return checkDrift(read(), LIBRARY, VALUES, state.io);
  }

  const start = () => {
    const manifest = manifestOf(tracked("a.md", "base\n", "one"), tracked("b.md", "base\n", "two"));
    return setup(
      { "a.md": "new\n", "b.md": "new\n" },
      { "a.md": "base\n", "b.md": "mine\n", [MANIFEST_PATH]: formatManifest(manifest) },
    );
  };

  it("brings files in sync, and keeps the kit of each one", async () => {
    const state = start();
    const after = await update(state, { type: "apply" });
    expect(after.map((file) => file.state)).toEqual(["in-sync", "in-sync"]);
    expect(after.map(({ file }) => file.kit)).toEqual(["one", "two"]);
    expect(parseManifest(state.files.get(MANIFEST_PATH) ?? "")?.kits).toEqual(["one", "two"]);
  });

  it("shows merged files as changed here", async () => {
    const after = await update(start(), { type: "merge", text: "both\n" });
    expect(after.map((file) => file.state)).toEqual(["local-changes", "local-changes"]);
  });
});

describe("detachFile", () => {
  it("only removes the file from the manifest", async () => {
    const manifest = manifestOf(tracked("a.md", "x", "one"), tracked("b.md", "x", "two"));
    const json = formatManifest({ ...manifest, future: 1 });
    const { io, files } = setup({}, { "a.md": "x", [MANIFEST_PATH]: json });
    await detachFile("A.md", io);
    const after = parseManifest(files.get(MANIFEST_PATH) ?? "");
    expect(after?.files.map((file) => file.targetPath)).toEqual(["b.md"]);
    expect(after).toMatchObject({ kits: ["two"], future: 1 });
    expect(files.get("a.md")).toBe("x");
  });

  it("never replaces a manifest that isn't valid", async () => {
    const { io, files } = setup({}, { [MANIFEST_PATH]: "not valid" });
    await expect(detachFile("a.md", io)).rejects.toThrow("isn't valid");
    expect(files.get(MANIFEST_PATH)).toBe("not valid");
  });
});
