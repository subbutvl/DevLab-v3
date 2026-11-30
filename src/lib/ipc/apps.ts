import { z } from "zod";
import type { AppKind, LaunchApp } from "@/core/apps";
import { call } from "./call";

const appSchema = z.object({
  id: z.string(),
  label: z.string(),
  kind: z.enum(["editor", "terminal"]),
  custom: z.boolean(),
  installed: z.boolean(),
  command: z.string().nullable(),
}) satisfies z.ZodType<LaunchApp>;

/** The editors and terminals for this system, in order of preference. */
export function listApps(): Promise<LaunchApp[]> {
  return call("apps_list", z.array(appSchema));
}

/**
 * Opens the native file picker, then a native confirmation that shows the exact command.
 * Both are in Rust, so this function can't choose or allow a program. Resolves to false
 * if the user cancels.
 */
export function addCustomApp(input: {
  kind: AppKind;
  label: string;
  args: string[];
}): Promise<boolean> {
  return call("apps_add_custom", z.boolean(), { ...input });
}

export async function removeCustomApp(id: string): Promise<void> {
  await call("apps_remove_custom", z.null(), { id });
}

export async function launchEditor(path: string, editorId: string): Promise<void> {
  await call("launch_editor", z.null(), { path, editorId });
}

export async function launchTerminal(path: string, terminalId: string): Promise<void> {
  await call("launch_terminal", z.null(), { path, terminalId });
}

/** Shows a project's folder in Explorer or Finder. */
export async function revealPath(path: string): Promise<void> {
  await call("reveal_path", z.null(), { path });
}
