import { expect, test, type Page } from "@playwright/test";

// Mock backend (src/lib/ipc/mockLibrary.ts and mockFiles.ts): "Web kit" has a file that
// differs from the project's, a new one, MCP settings that differ, and a script that can't
// be applied. "Small kit" has one new file. All projects share the same files.

const token = ["gh", "p_", "aB3dE5fG7hJ9kL2mN4pQ6rS8tV1wX3yZ5aB7"].join("");

const set = (page: Page, switches: Record<string, string>) =>
  page.evaluate((values) => {
    for (const [key, value] of Object.entries(values)) {
      localStorage.setItem(`devlab.mock.${key}`, value);
    }
  }, switches);

async function openKits(page: Page, switches: Record<string, string> = {}) {
  await page.goto("/onboarding");
  await set(page, switches);
  await page.getByRole("button", { name: "Get started" }).click();
  await page.getByRole("button", { name: "Add folder" }).click();
  await page.getByRole("button", { name: "Scan 1 folder" }).click();
  await page.getByRole("button", { name: "Import 2 projects" }).click();
  await page.getByRole("link", { name: "Library" }).click();
  await view(page, "Kits").click();
  await page.getByRole("button", { name: "Open a library…" }).click();
  await expect(kits(page)).toBeVisible();
}

const view = (page: Page, name: string) => page.getByRole("radio", { name, exact: true });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const kits = (page: Page) => page.getByRole("grid", { name: "Kits" });
const kit = (page: Page, name: string) => kits(page).getByRole("row").filter({ hasText: name });
const plan = (page: Page) => page.getByRole("grid", { name: "Files to apply" });
const file = (page: Page, name: string) => plan(page).getByRole("row").filter({ hasText: name });
const dialog = (page: Page) => page.getByRole("dialog");
const question = (page: Page) => page.getByRole("alertdialog");
const apply = (page: Page) => button(page, "Apply…");
const choose = (page: Page, path: string, name: string) =>
  page
    .getByRole("radiogroup", { name: `What to do with ${path}` })
    .getByText(name)
    .click();
const stored = (page: Page, key: string) =>
  page.evaluate((name) => sessionStorage.getItem(`devlab.mock.${name}`), key);

async function startApplying(page: Page, name: string) {
  await kit(page, name).click();
  await button(page, "Apply to a project…").click();
  const projects = page.getByRole("grid", { name: "Projects" });
  await projects.getByRole("row").filter({ hasText: "web-app" }).click();
  await expect(plan(page)).toBeVisible();
}

/** Skips everything in "Web kit" that needs a choice. */
async function skipConflicts(page: Page) {
  await file(page, "CLAUDE.md").click();
  await choose(page, "CLAUDE.md", "Skip");
  await file(page, ".mcp.json").click();
  await button(page, "Show").click();
  await choose(page, ".mcp.json", "Skip");
}

async function confirmApply(page: Page) {
  await apply(page).click();
  await question(page)
    .getByRole("button", { name: /apply$/i })
    .click();
}

test("shows every file, needs a choice for conflicts, and tracks the files", async ({ page }) => {
  await openKits(page);
  await startApplying(page, "Web kit");
  await expect(file(page, "CLAUDE.md")).toContainText("Needs a choice");
  await expect(file(page, "extra.mdc")).toContainText("New");
  await expect(file(page, ".mcp.json")).toContainText("Needs a choice");
  await expect(file(page, "run.sh")).toContainText("Can't be applied");
  await expect(page.getByText("2 files need a choice.")).toBeVisible();
  await expect(apply(page)).toBeDisabled();

  // The first conflict is shown, with both versions.
  const changes = page.getByRole("region", { name: "Changes in CLAUDE.md" });
  await expect(changes).toContainText("Rules for the web app");
  await expect(changes).toContainText("Web rules");
  await choose(page, "CLAUDE.md", "Overwrite");
  await file(page, "extra.mdc").click();
  await expect(page.getByText("These placeholders stay in the file: {{team}}")).toBeVisible();

  await skipMcp(page);
  await apply(page).click();
  const replaced = question(page).getByRole("list", { name: "Replaced" });
  await expect(replaced.getByRole("listitem")).toHaveText(["CLAUDE.md"]);
  const created = question(page).getByRole("list", { name: "New" });
  await expect(created.getByRole("listitem")).toHaveText([".cursor/rules/extra.mdc"]);
  await expect(question(page)).toContainText("creates .devlab/kit.json");
  // Enter doesn't replace anything.
  await expect(question(page).getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Enter");
  expect(await stored(page, "kitFile:CLAUDE.md")).toBeNull();

  await confirmApply(page);
  await expect(page.getByText("Applied Web kit to web-app")).toBeVisible();
  await expect(kits(page)).toBeVisible();
  expect(await stored(page, "kitFile:CLAUDE.md")).toContain("# Web rules");
  expect(await stored(page, "kitFile:.cursor/rules/extra.mdc")).toBe(
    "More rules for web-app and {{team}}\n",
  );
  expect(await stored(page, "kitFile:.mcp.json")).toBeNull();
  const manifest = (await stored(page, "kitFile:.devlab/kit.json")) ?? "";
  expect(JSON.parse(manifest)).toMatchObject({
    version: 1,
    library: { name: "my-library", remote: null },
    kits: ["web-kit"],
    files: [
      { targetPath: ".cursor/rules/extra.mdc", sourceCommit: null },
      { targetPath: "CLAUDE.md", sourceCommit: "a".repeat(40) },
    ],
  });
});

async function skipMcp(page: Page) {
  await file(page, ".mcp.json").click();
  await expect(page.getByText("library-key-456")).toBeHidden();
  await expect(page.getByRole("radiogroup", { name: /^What to do with/ })).toBeHidden();
  await button(page, "Show").click();
  await expect(page.getByText("library-key-456")).toBeVisible();
  await choose(page, ".mcp.json", "Skip");
}

test("warns about MCP settings before they are written", async ({ page }) => {
  await openKits(page);
  await startApplying(page, "Web kit");
  await choose(page, "CLAUDE.md", "Skip");
  await file(page, ".mcp.json").click();
  await button(page, "Show").click();
  await choose(page, ".mcp.json", "Overwrite");
  await apply(page).click();
  await expect(question(page)).toContainText("MCP settings can start programs");
});

test("merges by hand, and never loses it without asking", async ({ page }) => {
  await openKits(page);
  await startApplying(page, "Web kit");
  await choose(page, "CLAUDE.md", "Merge");
  const editor = page.getByLabel("Contents of CLAUDE.md");
  await expect(editor).toContainText("Rules for the web app");
  await editor.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText("# Merged\n");
  await expect.poll(() => stored(page, "unsaved")).toBe('"Web kit for web-app"');

  const discard = page.getByRole("alertdialog", { name: "Discard your choices?" });
  for (const leave of [
    button(page, "Back to kits"),
    button(page, "Another project…"),
    page.getByRole("link", { name: "Projects", exact: true }),
    view(page, "Sync"),
  ]) {
    await leave.click();
    await expect(discard).toBeVisible();
    await discard.getByRole("button", { name: "Cancel" }).click();
    await expect(editor).toContainText("# Merged");
  }

  await skipMcp(page);
  await apply(page).click();
  const merged = question(page).getByRole("list", { name: "Merged" });
  await expect(merged.getByRole("listitem")).toHaveText(["CLAUDE.md"]);
  await question(page).getByRole("button", { name: "Replace and apply" }).click();
  await expect(page.getByText("Applied Web kit to web-app")).toBeVisible();
  expect(await stored(page, "kitFile:CLAUDE.md")).toBe("# Merged\n");
  await expect.poll(() => stored(page, "unsaved")).toBe("null");
});

test("copies without linking the files to the library", async ({ page }) => {
  await openKits(page);
  await startApplying(page, "Small kit");
  await view(page, "Copy").click();
  await apply(page).click();
  await expect(question(page)).not.toContainText("kit.json");
  await question(page).getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("Applied Small kit to web-app")).toBeVisible();
  expect(await stored(page, "kitFile:docs/RULES.md")).toContain("# Web rules");
  expect(await stored(page, "kitFile:.devlab/kit.json")).toBeNull();
});

test("writes nothing if something changed since the preview", async ({ page }) => {
  await openKits(page);
  await startApplying(page, "Small kit");
  const change = { file: "docs/RULES.md", text: "# From another program\n" };
  await set(page, { externalChange: JSON.stringify(change) });
  await confirmApply(page);
  const alert = page.getByRole("alert").filter({ hasText: "Nothing was written" });
  await expect(alert).toBeVisible();
  await expect(apply(page)).toBeDisabled();
  expect(await stored(page, "kitFile:docs/RULES.md")).toBeNull();

  await button(page, "Check again").click();
  await expect(file(page, "docs/RULES.md")).toContainText("Needs a choice");
  const changes = page.getByRole("region", { name: "Changes in docs/RULES.md" });
  await expect(changes).toContainText("From another program");
});

test("says what was written if a file fails", async ({ page }) => {
  await openKits(page, { kitFails: ".cursor/rules/extra.mdc" });
  await startApplying(page, "Web kit");
  await choose(page, "CLAUDE.md", "Overwrite");
  await skipMcp(page);
  await confirmApply(page);
  const alert = page.getByRole("alert").filter({ hasText: "Not every file was written" });
  await expect(alert).toContainText(".cursor/rules/extra.mdc: It's open in another program.");
  await expect(alert).toContainText("Written: CLAUDE.md");
  const manifest = (await stored(page, "kitFile:.devlab/kit.json")) ?? "";
  expect(manifest).toContain('"targetPath": "CLAUDE.md"');
  expect(manifest).not.toContain("extra.mdc");
});

test("says if the files can't be tracked", async ({ page }) => {
  await openKits(page, { manifestFails: "1" });
  await startApplying(page, "Small kit");
  await confirmApply(page);
  const alert = page.getByRole("alert").filter({ hasText: "written, but not tracked" });
  await expect(alert).toContainText("Written: docs/RULES.md");
});

test("leaves a kit file that isn't valid alone", async ({ page }) => {
  await openKits(page);
  const change = { file: ".devlab/kit.json", text: "not valid" };
  await set(page, { externalChange: JSON.stringify(change) });
  await startApplying(page, "Small kit");
  await expect(view(page, "Copy")).toBeChecked();
  await view(page, "Track").click();
  await expect(page.getByText("Files can't be tracked: .devlab/kit.json isn't")).toBeVisible();
  await expect(apply(page)).toBeDisabled();
});

test("creates, edits and deletes kits", async ({ page }) => {
  await openKits(page);
  await expect(kit(page, "broken-kit")).toContainText("Not valid");
  await button(page, "New kit…").click();
  const save = dialog(page).getByRole("button", { name: "Save" });
  await dialog(page).getByLabel("Name").fill("My kit");
  await expect(dialog(page).getByText("Add at least one file.")).toBeVisible();
  await expect(save).toBeDisabled();

  await dialog(page).getByLabel("Search files to add").fill("web CLAUDE");
  await page.keyboard.press("Enter"); // only searches
  await dialog(page).getByRole("list", { name: "Files to add" }).getByRole("button").click();
  const path = dialog(page).getByLabel("Path in the project for rules/web-rules/CLAUDE.md");
  await expect(path).toHaveValue("CLAUDE.md");
  for (const bad of ["package.json", "../CLAUDE.md", ".git/x.md", "{{project.name}}.md"]) {
    await path.fill(bad);
    await expect(path).toHaveAttribute("aria-invalid", "true");
    await expect(save).toBeDisabled();
  }
  await path.fill("docs/AGENTS.md");
  await save.click();
  await expect(kit(page, "My kit")).toHaveAttribute("aria-selected", "true");
  expect(JSON.parse((await stored(page, "kit:my-kit")) ?? "")).toEqual({
    id: "my-kit",
    name: "My kit",
    description: "",
    items: [{ itemId: "rules/web-rules", file: "CLAUDE.md", targetPath: "docs/AGENTS.md" }],
  });

  // Fields that DevLab doesn't know are kept.
  await kit(page, "Small kit").click();
  await button(page, "Edit…").click();
  await dialog(page).getByLabel("Name").fill("Tiny kit");
  await save.click();
  await expect(kit(page, "Tiny kit")).toBeVisible();
  expect(await stored(page, "kit:small-kit")).toContain('"future": "kept"');

  await button(page, "Delete Tiny kit").click();
  const deleted = question(page).getByRole("list", { name: "What is deleted" });
  await expect(deleted.getByRole("listitem")).toHaveText(["kits/small-kit.json"]);
  await question(page)
    .getByRole("button", { name: /^Move to/ })
    .click();
  await expect(kit(page, "Tiny kit")).toBeHidden();
});

test("checks kits for secrets, and asks before changes are lost", async ({ page }) => {
  await openKits(page);
  await kit(page, "Small kit").click();
  await button(page, "Edit…").click();
  await dialog(page).getByLabel("Description (optional)").fill(`Use ${token}`);
  const save = dialog(page).getByRole("button", { name: "Save" });
  await expect(dialog(page).getByRole("alert")).toContainText("1 possible secret");
  await expect(save).toBeDisabled();
  await dialog(page).getByLabel("Name").press("Enter");
  expect(await stored(page, "kit:small-kit")).toBeNull();

  await page.keyboard.press("Escape");
  const discard = page.getByRole("alertdialog", { name: "Discard your changes?" });
  await discard.getByRole("button", { name: "Discard" }).click();
  await expect(dialog(page)).toBeHidden();
  expect(await stored(page, "kit:small-kit")).toBeNull();
});

test("works with the keyboard", async ({ page }) => {
  await openKits(page);
  await kits(page).getByRole("row").first().focus();
  await page.keyboard.press("End");
  await expect(kit(page, "Web kit")).toBeFocused();
  await page.keyboard.press("Enter");
  await button(page, "Apply to a project…").focus();
  await page.keyboard.press("Enter");
  const search = page.getByRole("searchbox", { name: "Search projects" });
  await expect(search).toBeFocused();
  await page.keyboard.type("web");
  const projects = page.getByRole("grid", { name: "Projects" });
  await expect(projects.getByRole("row")).toHaveCount(1);
  await projects.getByRole("row").focus();
  await page.keyboard.press("Enter");
  await file(page, "CLAUDE.md").focus();
  await page.keyboard.press("ArrowDown");
  await expect(file(page, "extra.mdc")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(file(page, "extra.mdc")).toHaveAttribute("aria-selected", "true");
  await skipConflicts(page);
  await expect(apply(page)).toBeEnabled();
});
