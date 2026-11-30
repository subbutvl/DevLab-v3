import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { z } from "zod";

/** Actions sent by the native app menu (src-tauri/src/menu.rs). */
export const menuActionSchema = z.enum(["settings", "rescan", "palette"]);
export type MenuAction = z.infer<typeof menuActionSchema>;

export const MENU_EVENT = "menu://action";

export function onMenuAction(handler: (action: MenuAction) => void): Promise<UnlistenFn> {
  return listen<unknown>(MENU_EVENT, (event) => {
    const parsed = menuActionSchema.safeParse(event.payload);
    if (parsed.success) handler(parsed.data);
  });
}
