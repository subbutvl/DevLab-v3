import { getVersion } from "@tauri-apps/api/app";
import { z } from "zod";
import { toAppError } from "./errors";

export async function getAppVersion(): Promise<string> {
  try {
    return z.string().parse(await getVersion());
  } catch (error) {
    throw toAppError(error);
  }
}
