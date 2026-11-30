import { z } from "zod";
import { call } from "./call";

/** Opens a web link in the system browser. Rust refuses anything but http and https. */
export async function openLink(url: string): Promise<void> {
  await call("link_open", z.null(), { url });
}
