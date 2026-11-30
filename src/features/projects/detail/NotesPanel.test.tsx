import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "@/app/queryClient";
import { setProjectNotes } from "@/db/projects";
import { makeProject } from "@/test/factories";
import { NotesPanel, SAVE_DELAY_MS } from "./NotesPanel";

vi.mock("@/db", () => ({ getDb: () => Promise.resolve({}) }));
vi.mock("@/db/projects", () => ({ setProjectNotes: vi.fn() }));

const save = vi.mocked(setProjectNotes);
const savedTexts = () => save.mock.calls.map(([, id, notes]) => [id, notes]);

function setup() {
  return render(
    <QueryClientProvider client={createQueryClient()}>
      <NotesPanel project={makeProject("app", { notes: "old" })} />
    </QueryClientProvider>,
  );
}

const type = (value: string) => {
  fireEvent.change(screen.getByRole("textbox", { name: "Notes" }), { target: { value } });
};

const wait = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

describe("NotesPanel", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    save.mockReset().mockResolvedValue();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("saves once after typing stops, and not when nothing changed", async () => {
    setup();
    await wait(SAVE_DELAY_MS * 2);
    expect(savedTexts()).toEqual([]);

    type("new");
    await wait(SAVE_DELAY_MS - 1);
    type("newer");
    await wait(SAVE_DELAY_MS - 1);
    expect(savedTexts()).toEqual([]);
    await wait(1);
    expect(savedTexts()).toEqual([["app", "newer"]]);
    await wait(SAVE_DELAY_MS);
    expect(screen.getByRole("status")).toHaveTextContent("Saved");
  });

  it("saves right away when the field or the page is left", async () => {
    const { unmount } = setup();
    type("a");
    fireEvent.blur(screen.getByRole("textbox"));
    await wait(0);
    expect(savedTexts()).toEqual([["app", "a"]]);

    type("ab");
    unmount();
    await wait(0);
    expect(savedTexts()).toEqual([
      ["app", "a"],
      ["app", "ab"],
    ]);
  });

  it("keeps the text when saving fails, and can retry", async () => {
    save.mockRejectedValueOnce(new Error("disk full"));
    setup();
    type("important");
    await wait(SAVE_DELAY_MS * 2);
    expect(screen.getByRole("textbox")).toHaveValue("important");
    expect(screen.getByRole("status")).toHaveTextContent("Not saved");

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await wait(SAVE_DELAY_MS);
    expect(savedTexts()).toEqual([
      ["app", "important"],
      ["app", "important"],
    ]);
    expect(screen.getByRole("status")).toHaveTextContent("Saved");
  });
});
