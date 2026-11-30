import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { z } from "zod";
import type { TrayProjects } from "@/core/tray";
import { call } from "./call";

/** The global shortcut, the tray and file watching. Only Rust uses them (ADR-0007). */

const stateSchema = z.object({
  shortcut: z.string().nullable(),
  shortcutProblem: z.string().nullable(),
  tray: z.boolean(),
  keepRunning: z.boolean(),
});

export type DesktopState = z.infer<typeof stateSchema>;

export function getDesktopState(): Promise<DesktopState> {
  return call("desktop_state", stateSchema);
}

/** Null turns it off. If another program uses it, this fails and the old one stays. */
export async function setShortcut(shortcut: string | null): Promise<void> {
  await call("desktop_set_shortcut", z.null(), { shortcut });
}

/** `keepRunning` needs the tray icon. */
export async function setTray(tray: boolean, keepRunning: boolean): Promise<void> {
  await call("desktop_set_tray", z.null(), { tray, keepRunning });
}

export async function setTrayProjects(projects: TrayProjects): Promise<void> {
  await call("desktop_set_projects", z.null(), { projects });
}

/** Watches this project instead of the last one. */
export async function startWatching(project: string, skipDirs: string[]): Promise<void> {
  await call("watch_start", z.null(), { project, skipDirs });
}

/** Does nothing if another project is watched by now. */
export async function stopWatching(project: string): Promise<void> {
  await call("watch_stop", z.null(), { project });
}

export const OPEN_PROJECT_EVENT = "tray://open-project";
export const CHANGED_EVENT = "watch://changed";

function onText(event: string, handler: (text: string) => void): Promise<UnlistenFn> {
  return listen<unknown>(event, ({ payload }) => {
    const parsed = z.string().safeParse(payload);
    if (parsed.success) handler(parsed.data);
  });
}

/** Calls `handler` with the id of a project chosen in the tray menu. */
export function onOpenProject(handler: (projectId: string) => void): Promise<UnlistenFn> {
  return onText(OPEN_PROJECT_EVENT, handler);
}

/** Calls `handler` with the path of the watched project after something in it changed. */
export function onProjectChanged(handler: (project: string) => void): Promise<UnlistenFn> {
  return onText(CHANGED_EVENT, handler);
}
