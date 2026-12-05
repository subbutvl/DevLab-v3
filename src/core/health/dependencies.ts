import { providerFor } from "../providers/registry";
import type {
  DependencyCheck,
  DependencyReport,
  RuntimeUse,
  Severity,
  StackProvider,
} from "../providers/types";
import type { Project, StackInfo } from "../types";
import { matchesQuery } from "./sizes";

/** Dependency health: runtimes and package checks (SPEC-phase-7.md §9, ADR-0014). */

/** Support that ends within this many days is shown as ending. */
export const ENDING_DAYS = 180;
/** A check older than this is old. */
export const OLD_CHECK_DAYS = 7;
const DAY = 24 * 60 * 60 * 1000;

export type RuntimeState = "ended" | "ending" | "supported" | "unknown";

export interface RuntimeRow extends RuntimeUse {
  state: RuntimeState;
}

/** The last check of one stack, as stored. */
export interface StoredCheck {
  projectId: string;
  root: string;
  stack: string;
  checkedAt: string;
  report: DependencyReport;
}

export interface StackRow {
  stack: StackInfo;
  /** How it's checked, or null with `unsupported` saying why not. */
  check: DependencyCheck | null;
  unsupported: string | null;
  last: StoredCheck | null;
}

export type DepsProject = Pick<
  Project,
  "id" | "name" | "path" | "stacks" | "missing" | "archive" | "scannedAt" | "lastActivityAt"
>;

export interface DependencyRow<P extends DepsProject> {
  project: P;
  runtimes: RuntimeRow[];
  stacks: StackRow[];
  /** At least one stack can be checked. */
  checkable: boolean;
  /** The oldest check of its checked stacks; null if none was checked. */
  checkedAt: string | null;
  /** Null until every checkable stack was checked without failing. */
  outdated: number | null;
  vulnerable: number | null;
  worst: Severity | null;
  /** Stacks whose last check failed. */
  failed: number;
  old: boolean;
}

export function runtimeState(supportEnds: string | null, now: Date): RuntimeState {
  if (supportEnds === null) return "unknown";
  const ends = Date.parse(`${supportEnds}T00:00:00Z`);
  if (Number.isNaN(ends)) return "unknown";
  if (ends <= now.getTime()) return "ended";
  return ends - now.getTime() <= ENDING_DAYS * DAY ? "ending" : "supported";
}

const SEVERITY_ORDER: readonly Severity[] = ["unknown", "low", "moderate", "high", "critical"];

export function worstSeverity(severities: readonly Severity[]): Severity | null {
  let worst: Severity | null = null;
  for (const severity of severities) {
    if (worst === null || SEVERITY_ORDER.indexOf(severity) > SEVERITY_ORDER.indexOf(worst)) {
      worst = severity;
    }
  }
  return worst;
}

const checkKey = (projectId: string, root: string, stack: string) =>
  `${projectId}\u0000${root}\u0000${stack}`;

function stackRow(
  project: DepsProject,
  stack: StackInfo,
  provider: StackProvider | undefined,
  checks: ReadonlyMap<string, StoredCheck>,
): StackRow {
  const plan = provider?.dependencyCheck(stack) ?? { unsupported: "Unknown stack." };
  const last = checks.get(checkKey(project.id, stack.root, stack.stack)) ?? null;
  return "unsupported" in plan
    ? { stack, check: null, unsupported: plan.unsupported, last: null }
    : { stack, check: plan, unsupported: null, last };
}

function isOld(checkedAt: string, project: DepsProject, now: Date): boolean {
  const at = Date.parse(checkedAt);
  if (Number.isNaN(at) || now.getTime() - at > OLD_CHECK_DAYS * DAY) return true;
  return checkedAt < project.scannedAt;
}

/** One row for each project that isn't missing or archived and has a stack. */
export function dependencyRows<P extends DepsProject>(
  projects: readonly P[],
  checks: readonly StoredCheck[],
  now: Date,
  providers?: readonly StackProvider[],
): DependencyRow<P>[] {
  const byKey = new Map(
    checks.map((check) => [checkKey(check.projectId, check.root, check.stack), check]),
  );
  return projects
    .filter((project) => !project.missing && project.archive === null && project.stacks.length > 0)
    .map((project) => {
      const runtimes = new Map<string, RuntimeRow>();
      const stacks = project.stacks.map((stack) => {
        const provider = providerFor(stack.stack, providers);
        for (const runtime of provider?.runtimes(stack) ?? []) {
          runtimes.set(runtime.label, {
            ...runtime,
            state: runtimeState(runtime.supportEnds, now),
          });
        }
        return stackRow(project, stack, provider, byKey);
      });
      const checkable = stacks.filter((row) => row.check !== null);
      const done = checkable.map((row) => row.last).filter((last) => last !== null);
      const reports = done.map((last) => last.report);
      const passed = reports.filter((report) => report.ok);
      const complete = checkable.length > 0 && passed.length === checkable.length;
      const checkedAt = done.reduce<string | null>(
        (oldest, last) => (oldest === null || last.checkedAt < oldest ? last.checkedAt : oldest),
        null,
      );
      return {
        project,
        runtimes: [...runtimes.values()],
        stacks,
        checkable: checkable.length > 0,
        checkedAt,
        outdated: complete ? passed.reduce((sum, r) => sum + r.outdated.length, 0) : null,
        vulnerable: complete ? passed.reduce((sum, r) => sum + r.vulnerable.length, 0) : null,
        worst: worstSeverity(passed.flatMap((r) => r.vulnerable.map((v) => v.severity))),
        failed: reports.length - passed.length,
        old: done.some((last) => isOld(last.checkedAt, project, now)),
      };
    });
}

export const DEPENDENCY_SHOWS = ["all", "findings", "unchecked", "runtime"] as const;
export type DependencyShow = (typeof DEPENDENCY_SHOWS)[number];
export type DependencySort = "name" | "outdated" | "vulnerable" | "checked";

export interface DependencyView {
  query: string;
  show: DependencyShow;
  sort: DependencySort;
  descending: boolean;
}

export const DEFAULT_DEPENDENCY_VIEW: DependencyView = {
  query: "",
  show: "all",
  sort: "name",
  descending: false,
};

export function hasFindings(row: DependencyRow<DepsProject>): boolean {
  return (
    (row.outdated ?? 0) > 0 ||
    (row.vulnerable ?? 0) > 0 ||
    row.failed > 0 ||
    row.runtimes.some((runtime) => runtime.state === "ended" || runtime.state === "ending")
  );
}

function shows(row: DependencyRow<DepsProject>, show: DependencyShow): boolean {
  switch (show) {
    case "all":
      return true;
    case "findings":
      return hasFindings(row);
    case "unchecked":
      return row.checkable && row.checkedAt === null;
    case "runtime":
      return row.runtimes.some(
        (runtime) => runtime.state === "ended" || runtime.state === "ending",
      );
  }
}

/** Search, filter and sort. Rows without the sorted value come last, by name. */
export function viewDependencyRows<P extends DepsProject>(
  rows: readonly DependencyRow<P>[],
  view: DependencyView,
): DependencyRow<P>[] {
  const valueOf = (row: DependencyRow<P>): number | string | null => {
    switch (view.sort) {
      case "outdated":
        return row.outdated;
      case "vulnerable":
        return row.vulnerable;
      case "checked":
        return row.checkedAt;
      case "name":
        return row.project.name;
    }
  };
  const byName = (a: DependencyRow<P>, b: DependencyRow<P>) =>
    a.project.name.localeCompare(b.project.name) || a.project.path.localeCompare(b.project.path);
  const direction = view.descending ? -1 : 1;
  return rows
    .filter(
      (row) =>
        shows(row, view.show) && matchesQuery(view.query, row.project.name, row.project.path),
    )
    .sort((a, b) => {
      if (view.sort === "name") return byName(a, b) * direction;
      const x = valueOf(a);
      const y = valueOf(b);
      if (x === null || y === null) return Number(x === null) - Number(y === null) || byName(a, b);
      const order =
        typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
      return order * direction || byName(a, b);
    });
}
