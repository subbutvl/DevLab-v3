import { describe, expect, it } from "vitest";
import { normalizeFolder, projectNameProblem, showCommand, styleFor } from "./newProject";

describe("projectNameProblem", () => {
  // The same names as in src-tauri/src/scaffold/create_tests.rs.
  it.each(["a", "app", "my-app", "app2", "a1-b2-c3", "a".repeat(50)])("allows %s", (name) => {
    expect(projectNameProblem(name)).toBeNull();
  });

  it.each([
    "",
    "-",
    "-app",
    "--help",
    "app-",
    "my--app",
    "App",
    "my_app",
    "my app",
    "1app",
    ".",
    "..",
    "a/b",
    "a\\b",
    "a.b",
    "a;b",
    "a&b",
    "a%PATH%",
    "$(a)",
    "`a`",
    "a\nb",
    "a\n",
    "a\0b",
    "é",
    "con",
    "nul",
    "com1",
    "lpt9",
    ".git",
    "a".repeat(51),
  ])("refuses %j", (name) => {
    expect(projectNameProblem(name)).not.toBeNull();
  });

  it("stays fast with a long name", () => {
    const start = performance.now();
    projectNameProblem(`${"a".repeat(50_000)}!`);
    projectNameProblem(`a${"-a".repeat(50_000)}!`);
    expect(performance.now() - start).toBeLessThan(1_000);
  });
});

describe("normalizeFolder", () => {
  it("uses slashes, and drops spaces and slashes at the end", () => {
    expect(normalizeFolder("")).toBe("");
    expect(normalizeFolder("  apps\\web/ ")).toBe("apps/web");
    // Not hidden: Rust refuses these.
    expect(normalizeFolder("../x")).toBe("../x");
    expect(normalizeFolder("/x")).toBe("/x");
  });
});

describe("styleFor", () => {
  it("keeps a style only if the template has it", () => {
    const styles = [{ id: "none" }, { id: "fancy" }];
    expect(styleFor(styles, "fancy")).toBe("fancy");
    expect(styleFor(styles, "other")).toBe("none");
    expect(styleFor(styles, null)).toBe("none");
    expect(styleFor([], "fancy")).toBeNull();
  });
});

describe("showCommand", () => {
  it("shows where each part ends", () => {
    const command = ["C:\\Program Files\\tool.exe", "new", "--name", "my-app"];
    expect(showCommand(command)).toBe('"C:\\Program Files\\tool.exe" new --name my-app');
  });
});
