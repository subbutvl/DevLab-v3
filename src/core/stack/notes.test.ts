import { describe, expect, it } from "vitest";
import { notesFor, type StackNote } from "./notes";

const note = (title: string, ...choices: string[]): StackNote => {
  return { choices, title, text: "", fix: [] };
};

describe("notesFor", () => {
  const notes = [note("web", "web"), note("both", "web", "paint"), note("phone", "phone")];
  const titles = (...selected: string[]) => notesFor(notes, selected).map(({ title }) => title);

  it("shows a note if all its choices are chosen, in any order", () => {
    expect(titles("web")).toEqual(["web"]);
    expect(titles("paint", "web")).toEqual(["web", "both"]);
    expect(titles("phone", "table")).toEqual(["phone"]);
  });

  it("shows nothing for other selections", () => {
    expect(titles()).toEqual([]);
    expect(titles("paint")).toEqual([]);
  });
});
