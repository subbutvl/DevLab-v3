import { describe, expect, it } from "vitest";
import { makeProject } from "@/test/factories";
import { whyUnavailable } from "./unavailable";

describe("whyUnavailable", () => {
  const archivedAt = "2026-12-05T10:00:00.000Z";

  it("allows a project that is there, also when it's marked or moved to the archive", () => {
    expect(whyUnavailable(makeProject("app"))).toBeNull();
    for (const kind of ["marked", "moved"] as const) {
      const project = makeProject("app", { archive: { kind, zipPath: null, archivedAt } });
      expect(whyUnavailable(project)).toBeNull();
    }
  });

  it("refuses a zipped project, whose folder went to the trash", () => {
    const project = makeProject("app", {
      archive: { kind: "zipped", zipPath: "/archive/app.zip", archivedAt },
    });
    expect(whyUnavailable(project)).toBe("It was zipped. Unzip it to work on it");
  });

  it("refuses a missing project or one without a scan root", () => {
    expect(whyUnavailable(makeProject("app", { missing: true }))).toMatch(/missing/);
    expect(whyUnavailable(makeProject("app", { rootId: null }))).toMatch(/scan root/);
  });
});
