import { emit } from "@tauri-apps/api/event";

/**
 * The git changes of the mock project "web-app", of the library, or of a new project
 * ("fresh"), for the browser build.
 * They are kept in memory, and can be staged and committed. Their branches and remote too.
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
/** Set in localStorage: every push fails with this code, such as "CONFLICT". */
const PUSH_FAILS_KEY = "devlab.mock.pushFails";
/** Set in localStorage: how long fetch, pull and push take, in ms. */
const SLOW_KEY = "devlab.mock.gitSlow";
/** Set in localStorage: "diverged", "name" (another name on the remote), "long" (URL), or "many" (branches). */
const REMOTE_KEY = "devlab.mock.gitRemote";
/** Set in localStorage: the number of commits. */
const HISTORY_KEY = "devlab.mock.history";
/** Set in localStorage: only the first page of commits can be read. */
const HISTORY_FAILS_KEY = "devlab.mock.historyFails";
/** Set in localStorage: "merge" (with a conflict), "identity" (none) or "many" (changes). */
const STATE_KEY = "devlab.mock.gitState";

/** Set in localStorage: the line that the library's diffs add. */
const DIFF_LINE_KEY = "devlab.mock.libraryDiffLine";
/** Set in localStorage: another program stages a file in a new project. */
const OTHER_STAGES_KEY = "devlab.mock.gitOtherStages";

const hashOf = (index: number) => index.toString(16).padStart(8, "0").padEnd(40, "0");
const indexOf = (hash: string) => parseInt(hash.slice(0, 8), 16);

/** Commit 0 is the newest. Every tenth one merges a branch of one commit. */
function parentsOf(index: number, size: number): string[] {
  const position = index % 10;
  const parents = { 0: [1, 3], 2: [2], 3: [2] }[position] ?? [1];
  return parents
    .map((step) => index + step)
    .filter((parent) => parent < size)
    .map(hashOf);
}

const LONG_URL = `https://example.com/${"folder/".repeat(30)}web-app.git`;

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

export function createMockGit({ library = false, fresh = false } = {}) {
  const freshFiles = [
    change(".gitignore", { untracked: true }),
    change("src/app.txt", { untracked: true }),
  ];
  let changes: MockChange[] = fresh
    ? freshFiles
    : library
      ? [
          change("items/rules/web-rules/CLAUDE.md", { unstaged: "modified" }),
          change("items/prompt/new/item.json", { untracked: true }),
          change("cover.png", { untracked: true }),
        ]
      : [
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
  let current = library || fresh ? "main" : "feature/login";
  let local = library ? ["main"] : ["feature/login", "main"];
  let published = library ? [] : ["main", "fix/header"];
  let behind = 0;
  let cancel: (() => void) | null = null;

  const network = async (project: string) => {
    const time = Number(localStorage.getItem(SLOW_KEY) ?? 100);
    const cancelled = new Promise<true>((resolve) => {
      cancel = () => {
        resolve(true);
      };
    });
    try {
      for (const percent of [10, 45, 100]) {
        await emit("git://progress", { project, step: "Counting objects", percent });
        const waited = new Promise<false>((resolve) => {
          setTimeout(() => {
            resolve(false);
          }, time / 3);
        });
        if (await Promise.race([cancelled, waited])) fail("CANCELLED", "Cancelled.");
      }
    } finally {
      cancel = null;
    }
  };

  const state = () => localStorage.getItem(STATE_KEY);
  const historySize = () => Number(localStorage.getItem(HISTORY_KEY) ?? 230);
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

    isTrusted: (project: string) => trusted.includes(project),

    changes(project: string) {
      const list = visible();
      return {
        changes: list,
        total: state() === "many" ? 6_000 : list.length,
        branch: current,
        hasCommits: !fresh || commits > 0,
        operation: state() === "merge" ? "merge" : null,
        identity: state() === "identity" ? null : "Mock User <mock@example.com>",
        trusted: trusted.includes(project),
      };
    },

    diff(path: string, original: string | null, staged: boolean) {
      if ((library || fresh) && path !== "cover.png") {
        const line = localStorage.getItem(DIFF_LINE_KEY) ?? "New text";
        return {
          text: `${DIFF_HEADER(path)}@@ -1 +1,2 @@\n First\n+${line}\n`,
          truncated: false,
        };
      }
      if (path === "logo.png" || path === "cover.png") {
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
      // Tests read exactly what was staged.
      if (fresh) sessionStorage.setItem("devlab.mock.freshStaged", JSON.stringify(paths));
      if (fresh && localStorage.getItem(OTHER_STAGES_KEY) !== null) {
        changes = [...changes, change("other.txt", { staged: "added" })];
      }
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
      if (fresh) sessionStorage.setItem("devlab.mock.freshCommitted", subject);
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

    refs() {
      const mode = localStorage.getItem(REMOTE_KEY);
      const exists = published.includes(current);
      const otherName = mode === "name";
      const branch = (name: string, remote: string | null, index: number) => ({
        reference: remote === null ? `refs/heads/${name}` : `refs/remotes/${remote}/${name}`,
        name,
        remote,
        current: remote === null && name === current,
        timeMs: Date.now() - index * 3_600_000,
        subject: "A commit",
      });
      const many =
        mode === "many"
          ? Array.from({ length: 150 }, (_, index) => `many/${String(index + 1)}`)
          : [];
      const branches = [
        ...[...local, ...many].map((name, index) => branch(name, null, index)),
        ...published.map((name, index) => branch(name, "origin", index)),
      ];
      return {
        current,
        hasCommits: true,
        operation: state() === "merge" ? "merge" : null,
        upstream:
          exists || otherName
            ? {
                remote: "origin",
                branch: otherName ? "main" : current,
                gone: false,
                ahead: mode === "diverged" ? 1 : commits,
                behind: mode === "diverged" ? 2 : behind,
              }
            : null,
        fetchFrom: "origin",
        fetchProblem: null,
        pullProblem: exists || otherName ? null : "This branch doesn't follow a remote branch yet",
        pushTo: otherName
          ? null
          : {
              remote: "origin",
              branch: current,
              urls: [mode === "long" ? LONG_URL : "https://example.com/web-app.git"],
              first: !exists,
            },
        pushProblem: otherName ? "This branch follows “main”, which has a different name" : null,
        branches,
        total: mode === "many" ? branches.length + 500 : branches.length,
      };
    },

    async fetch(project: string) {
      requireTrust(project);
      await network(project);
      behind = 2;
      return null;
    },

    async pull(project: string) {
      requireTrust(project);
      await network(project);
      const result = behind > 0 ? "updated" : "upToDate";
      behind = 0;
      return result;
    },

    async push(project: string, branch: string, first: boolean) {
      requireTrust(project);
      if (first === published.includes(branch)) fail("CONFLICT", "Ask first.");
      await network(project);
      const code = localStorage.getItem(PUSH_FAILS_KEY);
      if (code !== null) fail(code, "The mock push failed.", "remote: not allowed");
      if (first) published = [...published, branch];
      commits = 0;
      return null;
    },

    cancel() {
      cancel?.();
      return cancel !== null;
    },

    switchTo(project: string, reference: string, confirmed: boolean) {
      requireTrust(project);
      if (!confirmed && visible().length > 0) fail("CONFLICT", "There are uncommitted changes.");
      const name = reference.replace(/^refs\/(heads|remotes\/origin)\//, "");
      if (!local.includes(name)) local = [...local, name];
      current = name;
      return null;
    },

    create(project: string, name: string) {
      requireTrust(project);
      if (name.includes(" ")) fail("INVALID_INPUT", "Git doesn't allow this branch name.");
      local = [...local, name];
      current = name;
      return null;
    },

    historyStart(all: boolean) {
      const label = (index: number, name: string, kind: string) => ({
        hash: hashOf(index),
        name,
        kind,
      });
      if (historySize() === 0) return { start: [], labels: [], incomplete: false };
      const first = all ? 0 : 1;
      return {
        start: [hashOf(first)],
        labels: [
          label(5, "v1.0", "tag"),
          label(1, "origin/main", "remote"),
          label(1, "v1.1", "tag"),
          label(1, current, "branch"),
          label(0, "fix/header", "branch"),
        ],
        incomplete: false,
      };
    },

    log(start: string[], skip: number) {
      if (skip > 0 && localStorage.getItem(HISTORY_FAILS_KEY) !== null) {
        fail("TIMEOUT", "Git took too long.");
      }
      const size = historySize();
      const first = indexOf(start[0] ?? "0") + skip;
      const commits = Array.from(
        { length: Math.max(Math.min(100, size - first), 0) },
        (_, offset) => {
          const index = first + offset;
          return {
            hash: hashOf(index),
            parents: parentsOf(index, size),
            author: "Mock User",
            timeMs: Date.now() - index * 7_200_000,
            subject: `Commit ${String(size - index)}`,
          };
        },
      );
      return { commits, more: first + commits.length < size };
    },

    commitInfo(hash: string) {
      const index = indexOf(hash);
      const size = historySize();
      const time = Date.now() - index * 7_200_000;
      return {
        hash,
        parents: parentsOf(index, size),
        author: "Mock User <mock@example.com>",
        committer: index % 2 === 0 ? "Mock User <mock@example.com>" : "Other <o@example.com>",
        authorTimeMs: time,
        commitTimeMs: time,
        message: `Commit ${String(size - index)}\n\nWhy it was needed.`,
        files: [
          { path: "src/main.ts", original: null, kind: "modified" },
          { path: "docs/renamed.md", original: "docs/first.md", kind: "renamed" },
          { path: "src/long.ts", original: null, kind: "added" },
          { path: "logo.png", original: null, kind: "modified" },
        ],
        totalFiles: 4,
      };
    },

    trustedList: () => trusted,

    untrust(path: string) {
      trusted = trusted.filter((item) => item !== path);
      return null;
    },
  };
}
