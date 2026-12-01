import { createHash } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

// Mock backend (src/lib/ipc/mockFiles.ts and mockLibrary.ts). The project has CLAUDE.md,
// AGENTS.md, docs/guide.md and .mcp.json. Other programs can write its kit file.

const WEB_RULES = "# Web rules\n\nSee [the guide](docs/guide.md).\n";
const PROJECT_CLAUDE = "# Rules for the web app\n\nSee [the guide](docs/guide.md).\n";

const hash = (text: string) => `sha256:${createHash("sha256").update(text).digest("hex")}`;

const tracked = (targetPath: string, applied: string, item: object = {}) => ({
  itemId: "rules/web-rules",
  file: "CLAUDE.md",
  kit: "web-kit",
  targetPath,
  mode: "track",
  sourceCommit: "a".repeat(40),
  appliedHash: hash(applied),
  ...item,
});

const manifest = (files: object[], library = "my-library") =>
  JSON.stringify({
    version: 1,
    library: { name: library, remote: null },
    kits: ["web-kit"],
    files,
  });

const set = (page: Page, switches: Record<string, string>) =>
  page.evaluate((values) => {
    for (const [key, value] of Object.entries(values)) {
      localStorage.setItem(`devlab.mock.${key}`, value);
    }
  }, switches);

const kitFile = (text: string) => ({
  externalChange: JSON.stringify({ file: ".devlab/kit.json", text }),
});

const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: true });
const files = (page: Page) => page.getByRole("grid", { name: "AI files" });
const file = (page: Page, name: string) => files(page).getByRole("row").filter({ hasText: name });
const pane = (page: Page) => page.getByRole("region", { name: "Tracked file" });
const question = (page: Page) => page.getByRole("alertdialog");
const stored = (page: Page, key: string) =>
  page.evaluate((name) => sessionStorage.getItem(`devlab.mock.${name}`), key);

async function openContext(page: Page, { library = true, kit = "" } = {}) {
  await page.goto("/onboarding");
  await page.getByRole("button", { name: "Get started" }).click();
  await page.getByRole("button", { name: "Add folder" }).click();
  await page.getByRole("button", { name: "Scan 1 folder" }).click();
  await page.getByRole("button", { name: "Import 2 projects" }).click();
  await page.getByRole("link", { name: "Library" }).click();
  if (library) {
    await page.getByRole("radio", { name: "Kits", exact: true }).click();
    await page.getByRole("button", { name: "Open a library…" }).click();
    await expect(page.getByRole("grid", { name: "Kits" })).toBeVisible();
  }
  await page.getByRole("link", { name: "Projects", exact: true }).click();
  await page.getByRole("grid", { name: "Projects" }).getByText("web-app", { exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "web-app" })).toBeVisible();
  if (kit !== "") await set(page, kitFile(kit));
  await page.getByRole("tab", { name: "AI Context" }).click();
  await expect(files(page)).toBeVisible();
}

test("lists the AI files of a project without kits", async ({ page }) => {
  await openContext(page);
  await expect(page.getByText("No files from the library are tracked here.")).toBeVisible();
  await expect(button(page, /^Update all/)).toBeHidden();
  await file(page, "CLAUDE.md").click();
  const preview = page.getByRole("region", { name: "Preview" });
  await expect(preview.getByRole("heading", { name: "Rules for the web app" })).toBeVisible();
  await expect(preview.getByRole("button", { name: "Add to library…" })).toBeVisible();

  await file(page, ".mcp.json").click();
  await expect(page.getByText("mock-key-123")).toBeHidden();
  await button(page, "Show").click();
  await expect(page.getByText("mock-key-123")).toBeVisible();

  // The tab is part of the address.
  await page.getByRole("tab", { name: "Overview" }).click();
  await page.goBack();
  await expect(files(page)).toBeVisible();
});

test("shows every state, and only reads allowed paths", async ({ page }) => {
  await openContext(page, {
    kit: manifest([
      tracked("CLAUDE.md", PROJECT_CLAUDE),
      tracked("AGENTS.md", WEB_RULES),
      tracked("docs/guide.md", "something else"),
      tracked("docs/gone.md", WEB_RULES),
      tracked("package.json", "x"),
    ]),
  });
  await expect(page.getByText("5 tracked files from 1 kit: web-kit")).toBeVisible();
  await expect(file(page, "CLAUDE.md")).toContainText("Update available");
  await expect(file(page, "AGENTS.md")).toContainText("Changed here");
  await expect(file(page, "docs/guide.md")).toContainText("Both changed");
  await expect(file(page, "docs/gone.md")).toContainText("Missing here");
  await expect(file(page, "package.json")).toContainText("Can't be compared");
  // Tracked files aren't listed twice.
  await expect(file(page, "CLAUDE.md")).toHaveCount(1);
  await expect(button(page, "Update all from library (3)…")).toBeEnabled();

  await file(page, "AGENTS.md").click();
  const changes = page.getByRole("region", { name: "Changes in AGENTS.md" });
  await expect(changes).toContainText("Rules for the API");
  await expect(changes).toContainText("Web rules");
  await expect(pane(page)).toContainText("commit aaaaaaa");
  await expect(button(page, "Update from library…")).toBeHidden();

  await file(page, "package.json").click();
  await expect(pane(page)).toContainText("Kits can only write");
  await expect(page.getByText("@mock/storefront")).toBeHidden();
});

test("updates a file after its changes are shown and confirmed", async ({ page }) => {
  const other = tracked("AGENTS.md", WEB_RULES, { kit: "other-kit" });
  await openContext(page, { kit: manifest([tracked("CLAUDE.md", PROJECT_CLAUDE), other]) });
  await file(page, "CLAUDE.md").click();
  await button(page, "Update from library…").click();

  const plan = page.getByRole("grid", { name: "Files to apply" });
  await expect(plan.getByRole("row")).toHaveCount(1);
  await expect(page.getByRole("radiogroup", { name: "After applying" })).toBeHidden();
  const changes = page.getByRole("region", { name: "Changes in CLAUDE.md" });
  await expect(changes).toContainText("Web rules");
  await expect(button(page, "Update…")).toBeDisabled();
  await page
    .getByRole("radiogroup", { name: "What to do with CLAUDE.md" })
    .getByText("Overwrite")
    .click();
  await button(page, "Update…").click();
  const replaced = question(page).getByRole("list", { name: "Replaced" });
  await expect(replaced.getByRole("listitem")).toHaveText(["CLAUDE.md"]);
  expect(await stored(page, "kitFile:CLAUDE.md")).toBeNull();
  await question(page).getByRole("button", { name: "Replace and update" }).click();

  await expect(page.getByText("Updated web-app")).toBeVisible();
  await expect(file(page, "CLAUDE.md")).toContainText("In sync");
  expect(await stored(page, "kitFile:CLAUDE.md")).toBe(WEB_RULES);
  // Each file keeps its own kit, and the other one didn't change.
  const saved: unknown = JSON.parse((await stored(page, "kitFile:.devlab/kit.json")) ?? "");
  expect(saved).toMatchObject({
    kits: ["other-kit", "web-kit"],
    files: [other, { targetPath: "CLAUDE.md", kit: "web-kit", appliedHash: hash(WEB_RULES) }],
  });
});

test("updates all files together, and shows merged ones as changed", async ({ page }) => {
  await openContext(page, {
    kit: manifest([tracked("CLAUDE.md", "old"), tracked("docs/gone.md", WEB_RULES)]),
  });
  await button(page, "Update all from library (2)…").click();
  await page
    .getByRole("radiogroup", { name: "What to do with CLAUDE.md" })
    .getByText("Merge")
    .click();
  await page.getByLabel("Contents of CLAUDE.md").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText("# Merged\n");

  // Another tab or going back asks first.
  const discard = page.getByRole("alertdialog", { name: "Discard your choices?" });
  for (const leave of [
    page.getByRole("tab", { name: "Overview" }),
    button(page, "Back to AI Context"),
  ]) {
    await leave.click();
    await discard.getByRole("button", { name: "Cancel" }).click();
  }
  await button(page, "Update…").click();
  const created = question(page).getByRole("list", { name: "New" });
  await expect(created.getByRole("listitem")).toHaveText(["docs/gone.md"]);
  await question(page).getByRole("button", { name: "Replace and update" }).click();
  await expect(file(page, "CLAUDE.md")).toContainText("Changed here");
  await expect(file(page, "docs/gone.md")).toContainText("In sync");
  expect(await stored(page, "kitFile:CLAUDE.md")).toBe("# Merged\n");
});

test("writes nothing if a file changed since the update was shown", async ({ page }) => {
  await openContext(page, { kit: manifest([tracked("docs/gone.md", WEB_RULES)]) });
  await file(page, "docs/gone.md").click();
  await button(page, "Update from library…").click();
  await expect(page.getByRole("grid", { name: "Files to apply" })).toBeVisible();
  const change = { file: "docs/gone.md", text: "It's back\n" };
  await set(page, { externalChange: JSON.stringify(change) });
  await button(page, "Update…").click();
  await question(page).getByRole("button", { name: "Update", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Nothing was written" })).toBeVisible();
  expect(await stored(page, "kitFile:docs/gone.md")).toBeNull();
  expect(await stored(page, "kitFile:.devlab/kit.json")).toBeNull();
});

test("stops tracking a file without changing it", async ({ page }) => {
  await openContext(page, {
    kit: manifest([tracked("CLAUDE.md", PROJECT_CLAUDE), tracked("docs/gone.md", WEB_RULES)]),
  });
  await file(page, "CLAUDE.md").click();
  await button(page, "Stop tracking CLAUDE.md").click();
  await expect(question(page)).toContainText("The file itself stays as it is");
  expect(await stored(page, "kitFile:.devlab/kit.json")).toBeNull();
  await question(page).getByRole("button", { name: "Stop tracking" }).click();
  await expect(page.getByText("1 tracked file from 1 kit")).toBeVisible();
  await expect(file(page, "CLAUDE.md")).toContainText("Rules");
  expect(await stored(page, "kitFile:CLAUDE.md")).toBeNull();
});

test("only shows tracked MCP settings when asked", async ({ page }) => {
  const mcp = tracked(".mcp.json", "old", { itemId: "mcp-config/tools", file: "mcp.json" });
  await openContext(page, { kit: manifest([mcp]) });
  await file(page, ".mcp.json").click();
  await expect(file(page, ".mcp.json")).toContainText("Both changed");
  await expect(page.getByText(/mock-key-123|library-key-456/)).toHaveCount(0);
  await button(page, "Show").click();
  const changes = page.getByRole("region", { name: "Changes in .mcp.json" });
  await expect(changes).toContainText("mock-key-123");
  await expect(changes).toContainText("library-key-456");

  // The update asks again.
  await button(page, "Update from library…").click();
  await expect(page.getByText(/mock-key-123|library-key-456/)).toHaveCount(0);
  await expect(page.getByRole("radiogroup", { name: /^What to do with/ })).toBeHidden();
});

test("doesn't compare with another library, or without one", async ({ page }) => {
  await openContext(page, { kit: manifest([tracked("CLAUDE.md", PROJECT_CLAUDE)], "theirs") });
  await expect(file(page, "CLAUDE.md")).toContainText("Can't be compared");
  await expect(button(page, "Update all from library (0)…")).toBeDisabled();
  await file(page, "CLAUDE.md").click();
  await expect(pane(page)).toContainText("It comes from another library, “theirs”.");
});

test("says if there is no library", async ({ page }) => {
  await openContext(page, {
    library: false,
    kit: manifest([tracked("CLAUDE.md", PROJECT_CLAUDE)]),
  });
  await file(page, "CLAUDE.md").click();
  await expect(pane(page)).toContainText("Set it up in Library.");
});

test("leaves a kit file that isn't valid alone, and works with the keyboard", async ({ page }) => {
  await openContext(page, { kit: "not valid" });
  await expect(page.getByRole("alert")).toContainText(".devlab/kit.json isn't valid");
  await files(page).getByRole("row").first().focus();
  await page.keyboard.press("End");
  await page.keyboard.press("Home");
  await expect(files(page).getByRole("row").first()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(files(page).getByRole("row").first()).toHaveAttribute("aria-selected", "true");
  expect(await stored(page, "kitFile:.devlab/kit.json")).toBeNull();
});
