import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { z } from "zod";
import { BASIC_FILES, type Basics } from "@/core/projects/basics";
import { call } from "./call";
import { appErrorSchema } from "./errors";

/**
 * Creating projects (ADR-0011). Rust has the templates and decides what runs: only ids, a
 * name and a folder in a scan root can be sent.
 */

const templateSchema = z.object({
  id: z.string(),
  label: z.string(),
  description: z.string(),
  /** The CSS frameworks to choose from, with "none" first. Empty if there's no choice. */
  styles: z.array(z.object({ id: z.string(), label: z.string() })),
  /** The basic files that its tool doesn't create, so DevLab can add them. */
  basics: z.array(z.enum(BASIC_FILES)),
});

export type ProjectTemplate = z.infer<typeof templateSchema>;

export function listTemplates(): Promise<ProjectTemplate[]> {
  return call("scaffold_templates", z.array(templateSchema));
}

export interface NewProject {
  template: string;
  /** One of the template's styles, or null if it has none. */
  style: string | null;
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
  download: z.object({ name: z.string(), packages: z.number() }).nullable(),
  /** Files that DevLab changes after the tool, to add the chosen style. */
  changes: z.array(z.string()),
  /** Basic files that DevLab adds, unless the tool creates them. */
  adds: z.array(z.string()),
  /** Whether it can get its own repository. */
  git: z.enum(["available", "inRepository", "missing"]),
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
