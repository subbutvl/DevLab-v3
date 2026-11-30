import { expect, it } from "vitest";
import { trayProjects } from "./tray";

const project = (name: string, pinned: boolean, lastOpenedAt: string | null) => ({
  id: `id-${name}`,
  name,
  pinned,
  lastOpenedAt,
});

it("lists pinned projects by name, and then the last opened ones", () => {
  const found = trayProjects([
    project("zoo", true, "2026-01-09T00:00:00.000Z"),
    project("never", false, null),
    project("old", false, "2026-01-01T00:00:00.000Z"),
    project("new", false, "2026-01-02T00:00:00.000Z"),
    project("api", true, null),
  ]);
  expect(found).toEqual({
    pinned: [
      { id: "id-api", name: "api" },
      { id: "id-zoo", name: "zoo" },
    ],
    recent: [
      { id: "id-new", name: "new" },
      { id: "id-old", name: "old" },
    ],
  });
});

it("limits both groups", () => {
  const many = Array.from({ length: 30 }, (_, index) =>
    project(`p${String(index)}`, index % 2 === 0, "2026-01-01T00:00:00.000Z"),
  );
  const { pinned, recent } = trayProjects(many);
  expect([pinned.length, recent.length]).toEqual([5, 5]);
});
