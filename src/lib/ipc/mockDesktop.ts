/**
 * The global shortcut, the tray and file watching, for the browser build. Tests read what
 * Rust would have got from sessionStorage, and send its events themselves.
 */

/** Set in localStorage: another program uses every shortcut. */
const TAKEN_KEY = "devlab.mock.shortcutTaken";

export function createMockDesktop() {
  let shortcut: string | null = null;
  let tray = false;
  let keepRunning = false;

  return {
    state: () => ({ shortcut, shortcutProblem: null, tray, keepRunning }),

    setShortcut(next: string | null) {
      if (next !== null && localStorage.getItem(TAKEN_KEY) !== null) {
        // Rejects with the same plain { code, message } shape Rust sends.
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw {
          code: "CONFLICT",
          message: "This shortcut doesn't work. Another program probably uses it.",
        };
      }
      shortcut = next;
      return null;
    },

    setTray(nextTray: boolean, nextKeepRunning: boolean) {
      tray = nextTray;
      keepRunning = nextTray && nextKeepRunning;
      return null;
    },

    setProjects(projects: unknown) {
      sessionStorage.setItem("devlab.mock.trayProjects", JSON.stringify(projects));
      return null;
    },

    watch(project: string | null) {
      sessionStorage.setItem("devlab.mock.watching", JSON.stringify(project));
      return null;
    },

    unwatch(project: string) {
      if (sessionStorage.getItem("devlab.mock.watching") === JSON.stringify(project)) {
        this.watch(null);
      }
      return null;
    },

    reset() {
      shortcut = null;
      this.setTray(false, false);
      this.watch(null);
    },
  };
}
