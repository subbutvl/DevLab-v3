import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { z } from "zod";
import { BASIC_FILES, type Basics } from "@/core/projects/basics";
import { catalogProblems, type StackCatalog } from "@/core/stack/catalog";
import type { StackNote } from "@/core/stack/notes";
import type { StackSet } from "@/core/stack/preview";
import { call } from "./call";
import { appErrorSchema } from "./errors";

/**
 * Creating projects (ADR-0011 and ADR-0012). Rust has the catalog and decides what runs:
 * only ids, a name, a folder in a scan root, and the choice of basic files can be sent.
 */

const needsSchema = z.object({ anyOf: z.array(z.string()), reason: z.string() });
const conflictSchema = z.object({ with: z.string(), reason: z.string() });

const noteSchema = z.object({
  choices: z.array(z.string()),
  title: z.string(),
  text: z.string(),
  fix: z.array(z.string()),
});

const catalogSchema = z.object({
  categories: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      multiple: z.boolean(),
      required: z.boolean(),
      /** How to show that nothing is chosen. It isn't a choice, and is never sent. */
      none: z
        .object({
          label: z.string(),
          description: z.string(),
          /** As a choice's icon. */
          icon: z
            .string()
            .regex(/^[a-z0-9-]+$/)
            .nullable(),
        })
        .nullable(),
    }),
  ),
  choices: z.array(
    z.object({
      id: z.string(),
      category: z.string(),
      /** A heading in its category, or "". */
      group: z.string(),
      label: z.string(),
      description: z.string(),
      /** The base name of a pair in public/stack-icons/. It becomes part of an address. */
      icon: z
        .string()
        .regex(/^[a-z0-9-]+$/)
        .nullable(),
      /** The basic files that its tool doesn't create, so DevLab can add them. */
      basics: z.array(z.enum(BASIC_FILES)),
      needs: z.array(needsSchema),
      conflicts: z.array(conflictSchema),
    }),
  ),
  presets: z.array(z.object({ id: z.string(), label: z.string(), choices: z.array(z.string()) })),
  /** Only these can be created. */
  sets: z.array(
    z.object({
      choices: z.array(z.string()),
      commands: z.array(z.array(z.string())),
      files: z.array(z.string()).nullable(),
      changes: z.array(z.string()),
      adds: z.array(z.string()),
      copies: z.string().nullable(),
    }),
  ),
  notes: z.array(noteSchema),
}) satisfies z.ZodType<StackCatalog & { sets: StackSet[]; notes: StackNote[] }>;

export type ProjectCatalog = z.infer<typeof catalogSchema>;
export type CatalogChoice = ProjectCatalog["choices"][number];

/** Everything that can be chosen. It's part of the program, so it never changes. */
export async function getCatalog(): Promise<ProjectCatalog> {
  const catalog = await call("scaffold_catalog", catalogSchema);
  const [problem] = catalogProblems(catalog);
  if (problem !== undefined) throw new Error(`The list of choices has a mistake: ${problem}`);
  return catalog;
}

export interface NewProject {
  /** Ids from the catalog. Rust checks them again. */
  choices: string[];
  rootId: string;
  /** In the scan root, with `/`. "" is the root itself. */
  folder: string;
  name: string;
  basics: Basics;
}

const planSchema = z.object({
  /** Where the project goes. */
  path: z.string(),
  /** Everything that runs, in this order: each program and its arguments. */
  commands: z.array(z.array(z.string())),
  /** The tool and its version. */
  tool: z.string(),
  /** What is downloaded first. Rust asks in a native dialog before that. */
  download: z
    .object({
      name: z.string(),
      packages: z.number(),
      /** Whether it's a tool that runs. If not, DevLab only copies its files. */
      runs: z.boolean(),
    })
    .nullable(),
  /** Files that DevLab changes after the tool, for the choices and the name. */
  changes: z.array(z.string()),
  /** Files that DevLab creates for the choices. They never replace one. */
  creates: z.array(z.string()),
  /** Basic files that DevLab adds, unless the tool creates them. */
  adds: z.array(z.string()),
  /** Whether it can get its own repository. */
  git: z.enum(["available", "inRepository", "missing"]),
  /** From Rust, so the confirmation doesn't depend on what the page showed before. */
  notes: z.array(noteSchema),
});

export type ProjectPlan = z.infer<typeof planSchema>;

/** Checks everything, and changes nothing. */
export function planProject(project: NewProject): Promise<ProjectPlan> {
  return call("scaffold_plan", planSchema, { project });
}

const leftoverSchema = z.object({ id: z.string(), path: z.string() });

export type Leftover = z.infer<typeof leftoverSchema>;

const outcomeSchema = z.object({
  /** The new project, or null if it wasn't created. */
  path: z.string().nullable(),
  /** Chosen basic files that the tool already created, so they weren't added. */
  kept: z.array(z.string()),
  error: appErrorSchema.nullable(),
  /** What a failed creation left in DevLab's own data. */
  leftover: leftoverSchema.nullable(),
});

export type CreateOutcome = z.infer<typeof outcomeSchema>;

/** Only after the user confirmed the plan. Fails only if nothing was started. */
export function createProject(project: NewProject): Promise<CreateOutcome> {
  return call("scaffold_create", outcomeSchema, { project });
}

/** Stops the tool and everything it started. False if nothing is being created. */
export function cancelCreation(): Promise<boolean> {
  return call("scaffold_cancel", z.boolean());
}

export const SCAFFOLD_OUTPUT_EVENT = "scaffold://output";

/** Lines of plain text, from both outputs of the tool. */
export function onToolOutput(handler: (line: string) => void): Promise<UnlistenFn> {
  return listen<unknown>(SCAFFOLD_OUTPUT_EVENT, (event) => {
    const parsed = z.string().safeParse(event.payload);
    if (parsed.success) handler(parsed.data);
  });
}

/** Shows it in Explorer or Finder. */
export async function revealLeftover(id: string): Promise<void> {
  await call("scaffold_reveal_leftover", z.null(), { id });
}

/** Moves it to the Recycle Bin or Trash. Ask first. */
export async function trashLeftover(id: string): Promise<void> {
  await call("scaffold_trash_leftover", z.null(), { id });
}
