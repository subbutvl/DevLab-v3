import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SavedPreset } from "@/core/stack/presets";
import type { ProjectCatalog } from "@/lib/ipc/scaffold";
import { StackPresets } from "./StackPresets";

const saved: SavedPreset[] = [
  { id: "1", name: "Works", choices: ["web"], createdAt: "2026-12-02T10:00:00.000Z" },
  // Saved with an older version of DevLab.
  { id: "2", name: "Gone", choices: ["web", "old"], createdAt: "2026-12-02T10:00:00.000Z" },
  { id: "3", name: "Damaged", choices: [], createdAt: "2026-12-02T10:00:00.000Z" },
];

interface QueryState {
  data?: unknown;
  isError?: boolean;
  error?: Error;
  refetch?: () => void;
}

// What the query returns, changed by a test.
const query = vi.hoisted(() => {
  const current: QueryState = {};
  return { current };
});
vi.mock("./presetQueries", () => ({
  useStackPresets: () => query.current,
  useDeleteStackPreset: () => ({ mutate: vi.fn() }),
}));

const catalog: ProjectCatalog = {
  categories: [{ id: "base", label: "Project", multiple: false, required: true, none: null }],
  choices: [
    {
      id: "web",
      category: "base",
      group: "",
      label: "Web",
      description: "",
      icon: null,
      basics: [],
      needs: [],
      conflicts: [],
    },
  ],
  presets: [{ id: "builtin", label: "Built in", choices: ["web"] }],
  sets: [{ choices: ["web"], commands: [], files: null, changes: [], adds: [], copies: null }],
  notes: [],
};

describe("StackPresets", () => {
  beforeEach(() => {
    query.current = { data: saved };
  });

  it("keeps a saved preset that can't be used any more, and says why", async () => {
    const onChange = vi.fn();
    render(
      <StackPresets id="t" catalog={catalog} selected={[]} disabled={false} onChange={onChange} />,
    );
    const gone = screen.getByRole("button", { name: "Gone" });
    expect(gone).toHaveAttribute("aria-disabled", "true");
    expect(gone).toHaveAccessibleDescription("DevLab doesn't know old.");
    const damaged = screen.getByRole("button", { name: "Damaged" });
    expect(damaged).toHaveAccessibleDescription("Choose something for Project.");
    await userEvent.click(gone);
    await userEvent.click(damaged);
    expect(onChange).not.toHaveBeenCalled();

    // Both can still be deleted.
    expect(screen.getByRole("button", { name: "Delete the preset Gone" })).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: "Works" }));
    expect(onChange).toHaveBeenCalledWith(["web"]);
    // DevLab's own presets have no delete button.
    expect(screen.queryByRole("button", { name: "Delete the preset Built in" })).toBeNull();
  });

  it("says if the presets can't be loaded, instead of showing none", async () => {
    const refetch = vi.fn();
    query.current = { isError: true, error: new Error("The table can't be read."), refetch };
    render(
      <StackPresets id="t" catalog={catalog} selected={[]} disabled={false} onChange={vi.fn()} />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Couldn't load your presets: The table can't be read.",
    );
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(refetch).toHaveBeenCalledOnce();
    // DevLab's own presets still work.
    expect(screen.getByRole("button", { name: "Built in" })).toHaveAttribute(
      "aria-disabled",
      "false",
    );
  });

  it("shows the chosen one as pressed", () => {
    render(
      <StackPresets
        id="t"
        catalog={catalog}
        selected={["web"]}
        disabled={false}
        onChange={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Works" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Built in" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});
