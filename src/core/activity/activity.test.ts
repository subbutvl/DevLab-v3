import { describe, expect, it } from "vitest";
import { makeGit } from "@/test/factories";
import {
  ProjectUnavailableError,
  readActivities,
  readActivity,
  type ActivityInput,
  type ActivityIO,
} from "./read";
import {
  activitySettingsSchema,
  DEFAULT_ACTIVITY_SETTINGS,
  statusFor,
  validateThresholds,
} from "./status";

const COMMIT = "2026-03-10T00:00:00.000Z";
const FILE = "2026-01-05T00:00:00.000Z";
const FOLDER = "2025-12-01T00:00:00.000Z";

const project = (overrides: Partial<ActivityInput> = {}): ActivityInput => ({
  path: "/p",
  hasGit: true,
  dirModifiedAt: FOLDER,
  ...overrides,
});

const io = (overrides: Partial<ActivityIO> = {}): ActivityIO => ({
  readGit: () =>
    Promise.resolve({ summary: makeGit({ lastCommitAt: COMMIT }), newestChangeAt: null }),
  newestFileAt: () => Promise.resolve(FILE),
  ...overrides,
});

describe("statusFor", () => {
  const now = new Date("2026-07-01T00:00:00.000Z");
  const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();

  it.each([
    [-1, "active"],
    [0, "active"],
    [6.99, "active"],
    [7, "recent"],
    [29.99, "recent"],
    [30, "dormant"],
    [179.99, "dormant"],
    [180, "stale"],
  ])("%d days ago → %s", (days, status) => {
    expect(statusFor(daysAgo(days), DEFAULT_ACTIVITY_SETTINGS.thresholds, now)).toBe(status);
  });

  it("is unknown without a valid date, and uses custom thresholds", () => {
    expect(statusFor(null, DEFAULT_ACTIVITY_SETTINGS.thresholds, now)).toBeNull();
    expect(statusFor("nope", DEFAULT_ACTIVITY_SETTINGS.thresholds, now)).toBeNull();
    expect(statusFor(daysAgo(3), { active: 1, recent: 2, dormant: 4 }, now)).toBe("dormant");
  });
});

describe("activity settings", () => {
  it.each([
    [{ active: 0, recent: 30, dormant: 180 }, /whole numbers/],
    [{ active: 1.5, recent: 30, dormant: 180 }, /whole numbers/],
    [{ active: 1, recent: 2, dormant: 3651 }, /whole numbers/],
    [{ active: Number.NaN, recent: 2, dormant: 3 }, /whole numbers/],
    [{ active: 30, recent: 30, dormant: 180 }, /larger/],
    [{ active: 7, recent: 200, dormant: 180 }, /larger/],
  ])("rejects %j", (thresholds, message) => {
    expect(validateThresholds(thresholds)).toMatch(message);
  });

  it("falls back part by part", () => {
    const thresholds = { active: 9, recent: 8, dormant: 7 };
    expect(activitySettingsSchema.parse({ thresholds, backgroundRefresh: false })).toEqual({
      ...DEFAULT_ACTIVITY_SETTINGS,
      backgroundRefresh: false,
    });
  });
});

describe("readActivity", () => {
  it("uses the last commit, however old the folder's own date is", async () => {
    expect(await readActivity(project(), io())).toEqual({
      hasGit: true,
      git: makeGit({ lastCommitAt: COMMIT }),
      gitError: null,
      lastActivityAt: COMMIT,
      activitySource: "git",
    });
  });

  it.each([
    ["2026-03-12T00:00:00.000Z", "2026-03-12T00:00:00.000Z"],
    ["2026-03-01T00:00:00.000Z", COMMIT],
  ])("uses the later of the commit and the newest change (%s)", async (change, expected) => {
    const readGit = () =>
      Promise.resolve({ summary: makeGit({ lastCommitAt: COMMIT }), newestChangeAt: change });
    expect(await readActivity(project(), io({ readGit }))).toMatchObject({
      lastActivityAt: expected,
      activitySource: "git",
    });
  });

  it("uses file times without commits or a repository, then the folder's date", async () => {
    const noCommits = () => Promise.resolve({ summary: makeGit(), newestChangeAt: FILE });
    expect(await readActivity(project(), io({ readGit: noCommits }))).toMatchObject({
      hasGit: true,
      lastActivityAt: FILE,
      activitySource: "files",
    });

    const noRepo = { readGit: () => Promise.resolve(null) };
    expect(await readActivity(project(), io(noRepo))).toMatchObject({
      hasGit: false,
      git: null,
      lastActivityAt: FILE,
      activitySource: "files",
    });

    const noFiles = io({ ...noRepo, newestFileAt: () => Promise.resolve(null) });
    expect(await readActivity(project(), noFiles)).toMatchObject({ lastActivityAt: FOLDER });
    expect(await readActivity(project({ dirModifiedAt: null }), noFiles)).toMatchObject({
      lastActivityAt: null,
      activitySource: null,
    });
  });

  const known = { lastActivityAt: COMMIT, activitySource: "git", git: makeGit() } as const;

  it("reports a git error and keeps the last known commit date", async () => {
    const failing = io({ readGit: () => Promise.reject(new Error("Git took too long.")) });
    expect(await readActivity(project(known), failing)).toEqual({
      hasGit: true,
      git: null,
      gitError: "Git took too long.",
      lastActivityAt: COMMIT,
      activitySource: "git",
    });
    expect(await readActivity(project(), failing)).toMatchObject({
      gitError: "Git took too long.",
      lastActivityAt: FILE,
      activitySource: "files",
    });
  });

  it("keeps everything it knew about git while git isn't installed", async () => {
    expect(await readActivity(project(known), io({ readGit: null }))).toEqual({
      hasGit: true,
      git: makeGit(),
      gitError: null,
      lastActivityAt: COMMIT,
      activitySource: "git",
    });
  });

  it("doesn't keep an old commit date once the repository is gone", async () => {
    const readGit = () => Promise.resolve(null);
    expect(await readActivity(project(known), io({ readGit }))).toMatchObject({
      lastActivityAt: FILE,
      activitySource: "files",
    });
  });
});

describe("readActivities", () => {
  it("keeps going past projects it can't read", async () => {
    const newestFileAt = (path: string) => {
      if (path === "/gone") return Promise.reject(new ProjectUnavailableError("missing"));
      if (path === "/out") return Promise.reject(new ProjectUnavailableError("not-allowed"));
      if (path === "/bad") return Promise.reject(new Error("disk error"));
      return Promise.resolve(FILE);
    };
    const progress: number[] = [];
    const results = await readActivities(
      ["/gone", "/out", "/bad", "/ok"].map((path) => project({ path })),
      io({ readGit: () => Promise.resolve(null), newestFileAt }),
      { onProgress: (done) => progress.push(done) },
    );
    expect(results.map((r) => [r.project.path, r.kind])).toEqual([
      ["/gone", "missing"],
      ["/out", "skipped"],
      ["/bad", "skipped"],
      ["/ok", "read"],
    ]);
    expect(results[2]).toMatchObject({ error: "disk error" });
    expect(progress).toEqual([1, 2, 3, 4]);
  });

  it("reports a missing folder found by git, not a git error", async () => {
    const readGit = () => Promise.reject(new ProjectUnavailableError("missing"));
    const [result] = await readActivities([project()], io({ readGit }));
    expect(result?.kind).toBe("missing");
  });

  it("stops when asked", async () => {
    let read = 0;
    const newestFileAt = () => {
      read += 1;
      return Promise.resolve(FILE);
    };
    const results = await readActivities(
      [project(), project(), project()],
      io({ readGit: () => Promise.resolve(null), newestFileAt }),
      { concurrency: 1, shouldStop: () => read >= 1 },
    );
    expect(results.map((r) => r.kind)).toEqual(["read", "skipped", "skipped"]);
  });
});
