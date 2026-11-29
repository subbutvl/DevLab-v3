import { mockIPC } from "@tauri-apps/api/mocks";

/**
 * Fake backend for `pnpm dev` (browser only) and Playwright.
 * Extend the handler as commands are added in src-tauri/src/commands/.
 */
export function installMockIpc(): void {
  mockIPC(
    (cmd) => {
      switch (cmd) {
        case "plugin:app|version":
          return "0.1.0-mock";
        default:
          // Rejects with the same plain { code, message } shape Rust sends.
          // eslint-disable-next-line @typescript-eslint/only-throw-error
          throw { code: "NOT_FOUND", message: `Mock IPC: no handler for "${cmd}".` };
      }
    },
    { shouldMockEvents: true },
  );
}
