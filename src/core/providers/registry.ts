import { dotnetProvider } from "./dotnet";
import { nodeProvider } from "./node";
import { tauriProvider } from "./tauri";
import type { StackProvider } from "./types";

/**
 * Every stack provider, highest priority first. Adding a stack = adding a folder under
 * src/core/providers/ and listing it here; nothing else in the app names a stack.
 */
export const PROVIDERS: readonly StackProvider[] = [
  tauriProvider,
  dotnetProvider,
  nodeProvider,
].sort((a, b) => b.priority - a.priority);

export function providerFor(id: string, providers: readonly StackProvider[] = PROVIDERS) {
  return providers.find((provider) => provider.id === id);
}
