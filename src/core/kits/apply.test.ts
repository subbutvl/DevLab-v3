import { expect, it } from "vitest";
import {
  applyKit,
  applyProblem,
  previewKit,
  type ApplyIO,
  type ApplyMode,
  type ApplyRequest,
} from "./apply";
import type { KitDetails } from "./kit";
import { MANIFEST_PATH, parseManifest } from "./manifest";
import { defaultChoice, type Choice, type FileWrite } from "./plan";
import { sha256 } from "./sha256";

const KIT: KitDetails = {
  id: "react",
  name: "React",
  description: "",
  items: ["new.md", "same.md", "other.md"].map((targetPath) => ({
    itemId: `rules/${targetPath.replace(".md", "")}`,
    file: "CLAUDE.md",
    targetPath,
  })),
};
const VALUES = { "project.name": "shop", "project.stack": "React", "project.description": "" };
const LIBRARY = { name: "lib", remote: null };
const COMMIT = "c".repeat(40);

/** A library and a project in memory. Versions are the texts themselves. */
function setup() {
  const library = new Map(
    KIT.items.map((item) => [`${item.itemId}/${item.file}`, `# ${item.targetPath}\n`]),
  );
  const project = new Map([
    ["same.md", "# same.md\n"],
    ["other.md", "# mine\n"],
  ]);
  const writes: FileWrite[][] = [];
  const asked: string[][] = [];
  const io: ApplyIO = {
    readSource: ({ itemId, file }) => {
      const text = library.get(`${itemId}/${file}`);
      return Promise.resolve(
        text === undefined ? { kind: "problem", message: "Gone." } : { kind: "text", text },
      );
    },
    readTarget: (path) => {
      const text = project.get(path);
      return Promise.resolve(
        text === undefined ? { kind: "none" } : { kind: "text", text, version: text },
      );
    },
    getSources: (paths) => {
      asked.push(paths);
      return Promise.resolve(paths.map((path) => (path.includes("new") ? null : COMMIT)));
    },
    writeFiles: (files) => {
      writes.push(files);
      for (const { path, text } of files) project.set(path, text);
      return Promise.resolve({ written: files.map(({ path }) => path), failed: null });
    },
    saveManifest: (text, expected) => {
      if ((project.get(MANIFEST_PATH) ?? null) !== expected) throw new Error("Changed.");
      project.set(MANIFEST_PATH, text);
      return Promise.resolve();
    },
  };
  const request = async (mode: ApplyMode, other: Choice): Promise<ApplyRequest> => {
    const preview = await previewKit(KIT, VALUES, io);
    const choices = preview.files.map((file) => defaultChoice(file) ?? other);
    return {
      kitOf: () => "react",
      kit: KIT,
      library: LIBRARY,
      values: VALUES,
      preview,
      choices,
      mode,
    };
  };
  const manifest = () => parseManifest(project.get(MANIFEST_PATH) ?? "");
  return { library, project, writes, asked, io, request, manifest };
}

const APPLY: Choice = { type: "apply" };

it("writes the changes, and tracks them with their commit and hash", async () => {
  const { io, request, writes, manifest, asked } = setup();
  const outcome = await applyKit(await request("track", APPLY), io);
  expect(outcome).toEqual({
    kind: "done",
    written: ["new.md", "other.md"],
    failed: null,
    manifestProblem: null,
    tracked: 3,
  });
  expect(writes).toEqual([
    [
      { path: "new.md", text: "# new.md\n", expected: null },
      { path: "other.md", text: "# other.md\n", expected: "# mine\n" },
    ],
  ]);
  expect(asked[0]?.[0]).toBe("items/rules/new/CLAUDE.md");
  expect(manifest()).toMatchObject({ kits: ["react"], library: LIBRARY });
  expect(manifest()?.files).toMatchObject([
    { targetPath: "new.md", sourceCommit: null, kit: "react" },
    { targetPath: "other.md", sourceCommit: COMMIT },
    { targetPath: "same.md", appliedHash: `sha256:${sha256("# same.md\n")}` },
  ]);
});

it("doesn't write or track skipped files", async () => {
  const { io, request, project, manifest } = setup();
  await applyKit(await request("track", { type: "skip" }), io);
  expect(project.get("other.md")).toBe("# mine\n");
  expect(manifest()?.files.map((file) => file.targetPath)).toEqual(["new.md", "same.md"]);
});

it("keeps the library's hash after a merge by hand", async () => {
  const { io, request, project, manifest } = setup();
  await applyKit(await request("track", { type: "merge", text: "# both\n" }), io);
  expect(project.get("other.md")).toBe("# both\n");
  const merged = manifest()?.files.find((file) => file.targetPath === "other.md");
  expect(merged?.appliedHash).toBe(`sha256:${sha256("# other.md\n")}`);
});

it("copies without a manifest, and forgets tracked files that it replaces", async () => {
  const first = setup();
  await applyKit(await first.request("copy", APPLY), first.io);
  expect(first.project.has(MANIFEST_PATH)).toBe(false);
  expect(first.asked).toEqual([]);

  const { io, request, project, manifest } = setup();
  await applyKit(await request("track", APPLY), io);
  project.set("other.md", "# mine again\n");
  const outcome = await applyKit(await request("copy", APPLY), io);
  expect(outcome).toMatchObject({ written: ["other.md"], tracked: 0 });
  expect(manifest()?.files.map((file) => file.targetPath)).toEqual(["new.md", "same.md"]);
});

it.each<[string, (state: ReturnType<typeof setup>) => void]>([
  ["a file of the project", ({ project }) => project.set("other.md", "# changed\n")],
  ["a file that appears", ({ project }) => project.set("new.md", "# theirs\n")],
  ["a file that is deleted", ({ project }) => project.delete("same.md")],
  ["the library", ({ library }) => library.set("rules/same/CLAUDE.md", "# newer\n")],
  ["the kit file of the project", ({ project }) => project.set(MANIFEST_PATH, "{}")],
])("writes nothing if %s changed since the preview", async (_, change) => {
  const state = setup();
  const request = await state.request("track", APPLY);
  change(state);
  const before = new Map(state.project);
  expect(await applyKit(request, state.io)).toEqual({ kind: "changed" });
  expect(state.project).toEqual(before);
  expect(state.writes).toEqual([]);
});

it("tracks only what was written if a file fails", async () => {
  const { io, request, project, manifest } = setup();
  io.writeFiles = ([first]) => {
    if (first) project.set(first.path, first.text);
    const failed = { path: "other.md", message: "It's open in another program." };
    return Promise.resolve({ written: first ? [first.path] : [], failed });
  };
  const outcome = await applyKit(await request("track", APPLY), io);
  expect(outcome).toMatchObject({ written: ["new.md"], failed: { path: "other.md" }, tracked: 2 });
  expect(manifest()?.files.map((file) => file.targetPath)).toEqual(["new.md", "same.md"]);
});

it("says if the files were written but can't be tracked", async () => {
  const { io, request, project } = setup();
  io.saveManifest = () => Promise.reject(new Error("Read-only."));
  const outcome = await applyKit(await request("track", APPLY), io);
  expect(outcome).toMatchObject({ manifestProblem: "Read-only.", tracked: 0 });
  expect(project.get("new.md")).toBe("# new.md\n");
});

it("writes nothing if the commits can't be read", async () => {
  const { io, request, writes } = setup();
  io.getSources = () => Promise.reject(new Error("No git."));
  await expect(applyKit(await request("track", APPLY), io)).rejects.toThrow("No git.");
  expect(writes).toEqual([]);
});

it("never replaces a manifest that isn't valid", async () => {
  const { io, request, project } = setup();
  project.set(MANIFEST_PATH, "not valid");
  const tracking = await request("track", APPLY);
  expect(applyProblem(tracking.preview, tracking.choices, "track")).toContain("can't be tracked");
  await expect(applyKit(tracking, io)).rejects.toThrow("can't be tracked");
  expect(await applyKit(await request("copy", APPLY), io)).toMatchObject({ kind: "done" });
  expect(project.get(MANIFEST_PATH)).toBe("not valid");
});

it("needs a choice for every conflict, and at least one file", async () => {
  const { io, writes } = setup();
  const preview = await previewKit(KIT, VALUES, io);
  const choices = preview.files.map(defaultChoice);
  expect(applyProblem(preview, choices, "copy")).toBe("1 file needs a choice.");
  expect(applyProblem(preview, [], "copy")).toBe("3 files need a choice.");
  const skipped = preview.files.map((): Choice => ({ type: "skip" }));
  expect(applyProblem(preview, skipped, "copy")).toBe("Every file is skipped.");
  const base = { kitOf: () => "react", kit: KIT, library: LIBRARY, values: VALUES, preview };
  await expect(applyKit({ ...base, choices, mode: "copy" }, io)).rejects.toThrow("needs a choice");
  expect(writes).toEqual([]);
});
