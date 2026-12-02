import { z } from "zod";
import { PRESET_CHOICES_MAX, validatePresetName, type SavedPreset } from "@/core/stack/presets";
import type { SqlClient } from "./client";

const rowSchema = z.object({
  id: z.string(),
  name: z.string(),
  choices: z.string(),
  created_at: z.string(),
});

/** Ids like the catalog's: short, without spaces. Anything else in a row is dropped. */
const choicesSchema = z.array(z.string().regex(/^[a-z0-9-]{1,64}$/)).max(PRESET_CHOICES_MAX);

function parseChoices(text: string): string[] {
  try {
    const parsed = choicesSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : [];
  } catch {
    return []; // not JSON: the preset says that it can't be used
  }
}

/** By name. A damaged row has no choices, so it says why it can't be used. */
export async function listStackPresets(db: SqlClient): Promise<SavedPreset[]> {
  const rows = z
    .array(rowSchema)
    .parse(
      await db.select(
        "SELECT id, name, choices, created_at FROM stack_presets ORDER BY name COLLATE NOCASE",
      ),
    );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    choices: parseChoices(row.choices),
    createdAt: row.created_at,
  }));
}

export interface StackPresetInput {
  name: string;
  choices: readonly string[];
}

/** Throws a message for the user if the name is empty, too long or taken. */
export async function createStackPreset(
  db: SqlClient,
  input: StackPresetInput,
  now: string,
): Promise<SavedPreset> {
  const problem = validatePresetName(input.name);
  if (problem) throw new Error(problem);
  const name = input.name.trim();
  const choices = choicesSchema.parse([...new Set(input.choices)]);
  if (choices.length === 0) throw new Error("Choose something first.");
  // SQLite's NOCASE only folds ASCII letters, so "Äpp" and "äpp" are compared here.
  const names = z
    .array(z.object({ name: z.string() }))
    .parse(await db.select("SELECT name FROM stack_presets"));
  const key = (text: string) => text.normalize("NFC").toLocaleLowerCase("en");
  if (names.some((row) => key(row.name) === key(name))) {
    throw new Error(`A preset named "${name}" already exists.`);
  }
  const preset: SavedPreset = { id: crypto.randomUUID(), name, choices, createdAt: now };
  await db.execute(
    "INSERT INTO stack_presets (id, name, choices, created_at) VALUES ($1, $2, $3, $4)",
    [preset.id, preset.name, JSON.stringify(preset.choices), preset.createdAt],
  );
  return preset;
}

/** Only the preset. Projects that were created with it don't change. */
export async function deleteStackPreset(db: SqlClient, id: string): Promise<void> {
  await db.execute("DELETE FROM stack_presets WHERE id = $1", [id]);
}
