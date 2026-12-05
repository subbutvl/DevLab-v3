import { z } from "zod";

/** Dependency checks in the browser build (SPEC-phase-7.md §9). Fixed answers, no network. */

/** Set in localStorage: the path of a project whose npm check fails, as without a lockfile. */
const FAIL_KEY = "devlab.mock.depsFail";
/** Set in localStorage: how long each check takes, in ms, so it can be cancelled. */
const SLOW_KEY = "devlab.mock.depsSlow";

const NPM_OUTDATED = {
  lodash: { current: "4.17.20", wanted: "4.17.20", latest: "4.18.1", type: "dependencies" },
  typescript: { current: "4.9.5", wanted: "4.9.5", latest: "7.0.2", type: "devDependencies" },
};

const NPM_AUDIT = {
  auditReportVersion: 2,
  vulnerabilities: {
    lodash: {
      name: "lodash",
      severity: "high",
      isDirect: true,
      via: [
        {
          title: "Command Injection in lodash",
          url: "https://github.com/advisories/GHSA-35jh-r3h4-6jhm",
          severity: "high",
        },
      ],
    },
  },
};

const NPM_NO_LOCK = {
  error: {
    code: "ENOLOCK",
    summary: "This command requires an existing lockfile.",
    detail: "Try creating one first with: npm i --package-lock-only",
  },
};

const dotnetList = (packages: object[]) => ({
  version: 1,
  projects: [
    { path: "Api.csproj", frameworks: [{ framework: "net6.0", topLevelPackages: packages }] },
  ],
});

const DOTNET_OUTDATED = dotnetList([
  {
    id: "Newtonsoft.Json",
    requestedVersion: "12.0.1",
    resolvedVersion: "12.0.1",
    latestVersion: "13.0.4",
  },
]);

const DOTNET_VULNERABLE = dotnetList([
  {
    id: "Newtonsoft.Json",
    requestedVersion: "12.0.1",
    resolvedVersion: "12.0.1",
    vulnerabilities: [
      { severity: "High", advisoryurl: "https://github.com/advisories/GHSA-5crp-9r3c-p9vr" },
    ],
  },
]);

const argsSchema = z.object({
  checkId: z.string(),
  path: z.string(),
  root: z.string(),
  tool: z.string(),
});

function rejectWith(code: string, message: string): never {
  // eslint-disable-next-line @typescript-eslint/only-throw-error
  throw { code, message };
}

const output = (json: object, exitCode: number) => ({
  exitCode,
  stdout: JSON.stringify(json),
  stderr: "",
});

export function createMockDeps() {
  const running = new Map<string, { cancelled: boolean }>();
  return {
    async check(args: unknown) {
      const { checkId, path, tool } = argsSchema.parse(args);
      if (tool !== "npm" && tool !== "dotnet") {
        rejectWith("INVALID_INPUT", "DevLab can't check this kind of project.");
      }
      const state = { cancelled: false };
      running.set(checkId, state);
      try {
        const slow = Number(localStorage.getItem(SLOW_KEY) ?? "0");
        if (slow > 0) await new Promise((resolve) => setTimeout(resolve, slow));
        if (state.cancelled) rejectWith("CANCELLED", "Cancelled.");
      } finally {
        running.delete(checkId);
      }
      if (tool === "dotnet") {
        return { outdated: output(DOTNET_OUTDATED, 0), vulnerable: output(DOTNET_VULNERABLE, 0) };
      }
      if (localStorage.getItem(FAIL_KEY) === path) {
        return { outdated: output(NPM_OUTDATED, 1), vulnerable: output(NPM_NO_LOCK, 1) };
      }
      return { outdated: output(NPM_OUTDATED, 1), vulnerable: output(NPM_AUDIT, 1) };
    },
    /** Shares `health_cancel` with measuring, cleanup and archiving. */
    cancel(id: string) {
      const state = running.get(id);
      if (state) state.cancelled = true;
      return state !== undefined;
    },
  };
}
