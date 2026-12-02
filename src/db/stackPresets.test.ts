import { beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "@/test/memoryDb";
import type { SqlClient } from "./client";
import { createStackPreset, deleteStackPreset, listStackPresets } from "./stackPresets";

const NOW = "2026-12-02T10:00:00.000Z";

describe("stack presets", () => {
  let db: SqlClient;
  beforeEach(async () => {
    db = await createTestDb();
  });

  it("saves, lists by name and deletes", async () => {
    await createStackPreset(db, { name: "  Web  ", choices: ["react", "tailwind"] }, NOW);
    const app = await createStackPreset(db, { name: "app", choices: ["expo"] }, NOW);
    expect(app).toMatchObject({ name: "app", choices: ["expo"], createdAt: NOW });
    const names = (await listStackPresets(db)).map(({ name }) => name);
    expect(names).toEqual(["app", "Web"]);

    await deleteStackPreset(db, app.id);
    expect(await listStackPresets(db)).toMatchObject([
      { name: "Web", choices: ["react", "tailwind"] },
    ]);
  });

  it("refuses names that are empty, too long or taken, in any case", async () => {
    await createStackPreset(db, { name: "Web", choices: ["react"] }, NOW);
    const save = (name: string) => createStackPreset(db, { name, choices: ["vue"] }, NOW);
    await expect(save("   ")).rejects.toThrow("Enter a name.");
    await expect(save("x".repeat(61))).rejects.toThrow("Use at most 60 characters.");
    await expect(save(" web ")).rejects.toThrow('A preset named "web" already exists.');
    // Also letters that SQLite's NOCASE doesn't fold, and other ways to write them.
    await createStackPreset(db, { name: "Äpp", choices: ["react"] }, NOW);
    await expect(save("äpp")).rejects.toThrow('A preset named "äpp" already exists.');
    await expect(save("a\u0308pp")).rejects.toThrow("already exists.");
    expect(await listStackPresets(db)).toHaveLength(2);
  });

  it("only stores ids, once each", async () => {
    const save = (choices: string[]) => createStackPreset(db, { name: "x", choices }, NOW);
    await expect(save([])).rejects.toThrow("Choose something first.");
    await expect(save(["React app"])).rejects.toThrow();
    await expect(save(["../react"])).rejects.toThrow();
    await expect(save(Array.from({ length: 21 }, (_, i) => `c${i}`))).rejects.toThrow();
    expect(await listStackPresets(db)).toHaveLength(0);
    const saved = await save(["react", "react", "zod"]);
    expect(saved.choices).toEqual(["react", "zod"]);
  });

  it("keeps a damaged preset, without choices, so it can be deleted", async () => {
    const rows: [string, string][] = [
      ["a", "not json"],
      ["b", '{"react": true}'],
      ["c", '["react", "<script>"]'],
    ];
    for (const [id, choices] of rows) {
      await db.execute(
        "INSERT INTO stack_presets (id, name, choices, created_at) VALUES ($1, $2, $3, $4)",
        [id, `preset ${id}`, choices, NOW],
      );
    }
    const presets = await listStackPresets(db);
    expect(presets.map(({ choices }) => choices)).toEqual([[], [], []]);
    await deleteStackPreset(db, "b");
    expect(await listStackPresets(db)).toHaveLength(2);
  });
});
