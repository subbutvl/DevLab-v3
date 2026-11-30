/**
 * The git changes of the mock project "web-app", for the Git tab in the browser build. They
 * are kept in memory, and can be staged and committed.
 */

interface MockChange {
  path: string;
  original: string | null;
  staged: string | null;
  unstaged: string | null;
  untracked: boolean;
  conflict: boolean;
  submodule: boolean;
}

/** Set in localStorage: the user cancels the question about trust. */
const NO_TRUST_KEY = "devlab.mock.noTrust";
/** Set in localStorage: a hook stops every commit. */
const HOOK_FAILS_KEY = "devlab.mock.hookFails";
/** Set in localStorage: "merge" (with a conflict), "identity" (none) or "many" (changes). */
const STATE_KEY = "devlab.mock.gitState";

function fail(code: string, message: string, detail?: string): never {
  // Rejects with the same plain { code, message } shape Rust sends.
  // eslint-disable-next-line @typescript-eslint/only-throw-error
  throw { code, message, ...(detail === undefined ? {} : { detail }) };
}

const change = (path: string, extra: Partial<MockChange>): MockChange => ({
  path,
  original: null,
  staged: null,
  unstaged: null,
  untracked: false,
  conflict: false,
  submodule: false,
  ...extra,
});

const DIFF_HEADER = (path: string) =>
  `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n`;

export function createMockGit() {
  let changes: MockChange[] = [
    change("src/main.ts", { unstaged: "modified" }),
    change("src/old-name.ts", { unstaged: "deleted" }),
    change("src/long.ts", { unstaged: "modified" }),
    change("logo.png", { staged: "modified" }),
    change("docs/renamed.md", { staged: "renamed", original: "docs/first.md" }),
    change("docs/guide.md", { untracked: true }),
    change("data.bin", { untracked: true }),
    change("vendor/lib/", { untracked: true }),
  ];
  let trusted: string[] = [];
  let commits = 0;

  const state = () => localStorage.getItem(STATE_KEY);
  const visible = (): MockChange[] => {
    if (state() === "merge") return [change("src/fight.ts", { conflict: true }), ...changes];
    if (state() === "many") {
      return Array.from({ length: 5_000 }, (_, index) =>
        change(`many/file-${String(index + 1).padStart(4, "0")}.txt`, { untracked: true }),
      );
    }
    return changes;
  };
  const requireTrust = (project: string) => {
    if (!trusted.includes(project)) {
      fail("NOT_TRUSTED", "DevLab may not change this repository until you trust it.");
    }
  };

  return {
    reset() {
      trusted = [];
    },

    changes(project: string) {
      const list = visible();
      return {
        changes: list,
        total: state() === "many" ? 6_000 : list.length,
        branch: "feature/login",
        hasCommits: true,
        operation: state() === "merge" ? "merge" : null,
        identity: state() === "identity" ? null : "Mock User <mock@example.com>",
        trusted: trusted.includes(project),
      };
    },

    diff(path: string, original: string | null, staged: boolean) {
      if (path === "logo.png") {
        const text = `${DIFF_HEADER(path)}Binary files a/${path} and b/${path} differ\n`;
        return { text, truncated: false };
      }
      if (original !== null && staged) {
        const text = `diff --git a/${original} b/${path}\nrename from ${original}\nrename to ${path}\n`;
        return { text, truncated: false };
      }
      if (path === "src/long.ts") {
        const added = Array.from(
          { length: 6_000 },
          (_, index) => `+export const added${String(index + 1)} = "${"x".repeat(index % 150)}";\n`,
        ).join("");
        return { text: `${DIFF_HEADER(path)}@@ -1,0 +2,6000 @@\n${added}`, truncated: false };
      }
      const text =
        `${DIFF_HEADER(path)}@@ -1,3 +1,3 @@\n // Starts the app\n` +
        '-export const answer: number = 41;\n+export const answer: number = 42;\n console.log("ready");\n';
      return { text, truncated: false };
    },

    stage(project: string, paths: string[]) {
      requireTrust(project);
      changes = changes.map((item) =>
        paths.includes(item.path) && (item.untracked || item.unstaged !== null)
          ? {
              ...item,
              staged: item.untracked ? "added" : item.unstaged,
              unstaged: null,
              untracked: false,
            }
          : item,
      );
      return null;
    },

    unstage(project: string, paths: string[]) {
      requireTrust(project);
      changes = changes.flatMap((item) => {
        if (!paths.includes(item.path) || item.staged === null) return [item];
        if (item.staged === "added") return [{ ...item, staged: null, untracked: true }];
        if (item.original !== null) {
          // Both names are needed, like in git. Otherwise, half of the rename stays.
          if (!paths.includes(item.original)) fail("GIT_FAILED", "Only half of a rename.");
          return [
            change(item.original, { unstaged: "deleted" }),
            change(item.path, { untracked: true }),
          ];
        }
        return [{ ...item, staged: null, unstaged: item.staged }];
      });
      return null;
    },

    commit(project: string, subject: string) {
      requireTrust(project);
      if (localStorage.getItem(HOOK_FAILS_KEY) !== null) {
        fail(
          "GIT_FAILED",
          "Git didn't create the commit. A hook may have stopped it.",
          "pre-commit: lint failed\n  src/main.ts: 1 problem",
        );
      }
      if (subject.trim() === "") fail("INVALID_INPUT", "Enter a commit message.");
      changes = changes.flatMap((item) =>
        item.staged === null ? [item] : item.unstaged === null ? [] : [{ ...item, staged: null }],
      );
      commits += 1;
      return `abc123${String(commits)}`;
    },

    trust(project: string) {
      if (trusted.includes(project)) return true;
      if (localStorage.getItem(NO_TRUST_KEY) !== null) return false;
      trusted = [...trusted, project];
      return true;
    },

    trustedList: () => trusted,

    untrust(path: string) {
      trusted = trusted.filter((item) => item !== path);
      return null;
    },
  };
}
