import { expect, test, type Page } from "@playwright/test";

// Basic files and the library for new projects. Mock backend (src/lib/ipc/mockScaffold.ts,
// mockLibrary.ts and mockFiles.ts). All projects share the same files. "Small kit" has one
// new file, and "Rules spec" uses the same path.

const set = (page: Page, switches: Record<string, string>) =>
  page.evaluate((values) => {
    for (const [key, value] of Object.entries(values)) {
      localStorage.setItem(`devlab.mock.${key}`, value);
    }
  }, switches);

interface Options {
  /** Opens a library first. */
  library?: boolean;
  switches?: Record<string, string>;
}

async function openForm(page: Page, { library = false, switches = {} }: Options = {}) {
  await page.goto("/onboarding");
  await set(page, { libraryTemplates: "1", ...switches });
  await page.getByRole("button", { name: "Get started" }).click();
  await page.getByRole("button", { name: "Add folder" }).click();
  await page.getByRole("button", { name: "Scan 1 folder" }).click();
  await page.getByRole("button", { name: "Import 2 projects" }).click();
  if (library) {
    await page.getByRole("link", { name: "Library" }).click();
    await page.getByRole("radio", { name: "My library", exact: true }).click();
    await page.getByRole("button", { name: "Open a library…" }).click();
    await expect(page.getByRole("grid", { name: "Library items" })).toBeVisible();
    await page.getByRole("link", { name: "Projects", exact: true }).click();
  }
  await page.getByRole("button", { name: "New project…" }).click();
  // Tested in new-project-git.spec.ts.
  await page.getByRole("checkbox", { name: "Create a Git repository" }).click();
  await card(page, "Mock API").click();
  await page.getByLabel("Name", { exact: true }).fill("my-app");
}

const card = (page: Page, label: string) => page.getByRole("button", { name: label, exact: true });
const question = (page: Page) => page.getByRole("alertdialog");
const next = (page: Page) => page.getByRole("button", { name: "Continue…" });
const create = (page: Page) => question(page).getByRole("button", { name: "Create" });
const plan = (page: Page) => page.getByRole("grid", { name: "Files to apply" });
/** Not a click: Playwright doesn't click a button with `aria-disabled`. */
const tryToContinue = (page: Page) => page.getByLabel("Name", { exact: true }).press("Enter");
/** The text that was written to a file of the project, or null. */
const written = (page: Page, path: string) => stored(page, `kitFile:${path}`);
const stored = (page: Page, key: string) =>
  page.evaluate((name) => sessionStorage.getItem(`devlab.mock.${name}`), key);
const basics = async (page: Page): Promise<unknown> =>
  JSON.parse((await stored(page, "scaffoldBasics")) ?? "null");

async function choose(page: Page, label: string, option: string) {
  await page.getByLabel(label, { exact: true }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
  await expect(page.getByLabel(label, { exact: true })).toHaveText(option);
}

test("adds the basic files that were chosen", async ({ page }) => {
  await openForm(page);
  await page.getByLabel("Description in the README (optional)").fill(" An app ");
  await page.getByRole("checkbox", { name: ".gitignore" }).click();
  await choose(page, "License", "MIT");

  // MIT needs a name.
  await expect(page.getByText("Enter the name for the license.")).toBeVisible();
  await tryToContinue(page);
  await expect(question(page)).toBeHidden();
  await page.getByLabel("Name in the license").fill(" Example Co ");
  await expect(page.getByText("Enter the name for the license.")).toBeHidden();

  await next(page).click();
  await expect(question(page)).toContainText(
    "DevLab also adds README.md, .editorconfig, LICENSE, except the ones that the tool creates.",
  );
  await expect(question(page)).not.toContainText("Afterwards");
  await create(page).click();
  await expect(page.getByRole("heading", { level: 1, name: "my-app" })).toBeVisible();
  expect(await basics(page)).toEqual({
    readme: "An app",
    gitignore: false,
    editorconfig: true,
    license: { kind: "mit", holder: "Example Co", year: new Date().getFullYear() },
  });
});

test("a closing list doesn't take the focus from the next field", async ({ page }) => {
  await openForm(page);
  // Slow enough to always type while the list closes.
  await page.addStyleTag({ content: "* { animation-duration: 1500ms !important; }" });
  const license = page.getByLabel("License", { exact: true });
  await license.click();
  await page.getByRole("option", { name: "MIT", exact: true }).click();
  const holder = page.getByLabel("Name in the license");
  await holder.focus();
  await page.keyboard.type("Example");
  await expect(page.locator('[data-slot="select-content"]')).toHaveCount(0);
  await expect(holder).toBeFocused();
  await page.keyboard.type(" Co");
  await expect(holder).toHaveValue("Example Co");

  // Without another field, the list's button still gets the focus back.
  await license.click();
  await page.getByRole("option", { name: "MIT", exact: true }).click();
  await expect(page.locator('[data-slot="select-content"]')).toHaveCount(0);
  await expect(license).toBeFocused();
});

test("only offers what the template's tool doesn't create, and keeps the choices", async ({
  page,
}) => {
  await openForm(page, { switches: { scaffoldKept: "1" } });
  await page.getByLabel("Description in the README (optional)").fill("Kept");
  const readme = page.getByRole("checkbox", { name: "README.md" });
  await card(page, "Mock web").click();
  await expect(readme).toBeHidden();
  await expect(page.getByLabel("License", { exact: true })).toBeVisible();
  await expect(page.getByText("The template's own tool creates the others.")).toBeVisible();
  await card(page, "Mock app").click();
  await expect(page.getByRole("group", { name: "Basic files" })).toBeHidden();

  await card(page, "Mock API").click();
  await expect(readme).toBeChecked();
  await expect(page.getByLabel("Description in the README (optional)")).toHaveValue("Kept");
  await choose(page, "License", "Apache 2.0");
  await expect(page.getByLabel("Name in the license")).toBeHidden();
  await next(page).click();
  await create(page).click();
  // The tool created a README after all, so DevLab left it alone and says so.
  await expect(page.getByText("From its tool: README.md")).toBeVisible();
  expect(await basics(page)).toMatchObject({ readme: "Kept", license: { kind: "apache" } });
});

test("shows every file from the library before it writes any of them", async ({ page }) => {
  await openForm(page, { library: true });
  await choose(page, "AI kit", "Small kit");
  await choose(page, "Design system", "Acme design");
  await choose(page, "Spec template", "Feature spec");
  await next(page).click();
  await expect(question(page)).toContainText(
    "Afterwards, DevLab shows every file from “Small kit, Acme design, Feature spec”.",
  );
  await create(page).click();

  const title = "Apply “Small kit, Acme design, Feature spec” to my-app";
  await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
  const rows = plan(page).getByRole("row");
  for (const path of [
    "docs/RULES.md",
    "docs/specs/design-system/README.md",
    "docs/specs/feature.md",
  ]) {
    await expect(rows.filter({ hasText: path })).toContainText("New");
  }
  expect(await written(page, "docs/RULES.md")).toBeNull();
  await page.getByRole("button", { name: "Apply…" }).click();
  await question(page).getByRole("button", { name: "Apply" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "my-app" })).toBeVisible();

  expect(await written(page, "docs/RULES.md")).toContain("# Web rules");
  expect(await written(page, "docs/specs/design-system/README.md")).toBe(
    "# Acme design for my-app\n",
  );

  // Items that don't come from a kit aren't called one.
  await page.getByRole("tab", { name: "AI Context" }).click();
  await expect(
    page.getByText(
      "3 tracked files from 3 sources: small-kit, design-system/acme, spec-template/feature",
    ),
  ).toBeVisible();
  const files = page.getByRole("main").getByRole("grid");
  await files.getByRole("row").filter({ hasText: "docs/specs/feature.md" }).click();
  await expect(page.getByText("From spec-template/feature/feature.md")).not.toContainText("kit");
  await files.getByRole("row").filter({ hasText: "docs/RULES.md" }).click();
  await expect(page.getByText("From rules/web-rules/CLAUDE.md")).toContainText("kit small-kit");
});

async function mergeInNewProject(page: Page) {
  await openForm(page, { library: true });
  await choose(page, "AI kit", "Web kit");
  await next(page).click();
  await create(page).click();
  const actions = page.getByRole("radiogroup", { name: "What to do with CLAUDE.md" });
  await actions.getByText("Merge").click();
  const editor = page.getByLabel("Contents of CLAUDE.md");
  await editor.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText("# Merged\n");
  await expect.poll(() => stored(page, "unsaved")).toBe('"Web kit for my-app"');
}

test("opens the project after a merge was applied, without asking again", async ({ page }) => {
  await mergeInNewProject(page);
  await plan(page).getByRole("row").filter({ hasText: ".mcp.json" }).click();
  await page.getByRole("button", { name: "Show", exact: true }).click();
  const mcp = page.getByRole("radiogroup", { name: "What to do with .mcp.json" });
  await mcp.getByText("Skip").click();
  await page.getByRole("button", { name: "Apply…" }).click();
  await question(page).getByRole("button", { name: "Replace and apply" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "my-app" })).toBeVisible();
  await expect(question(page)).toBeHidden();
  expect(await written(page, "CLAUDE.md")).toBe("# Merged\n");
  await expect.poll(() => stored(page, "unsaved")).toBe("null");
});

test("asks only once before a merge is lost", async ({ page }) => {
  await mergeInNewProject(page);
  const skip = page.getByRole("button", { name: "Skip and open the project" });
  await skip.click();
  await expect(question(page)).toContainText("What you merged is lost.");
  await question(page).getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByLabel("Contents of CLAUDE.md")).toContainText("# Merged");

  await skip.click();
  await question(page).getByRole("button", { name: "Discard" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "my-app" })).toBeVisible();
  await expect(question(page)).toBeHidden();
  expect(await written(page, "CLAUDE.md")).toBeNull();
});

test("the project stays if the library step is skipped", async ({ page }) => {
  await openForm(page, { library: true, switches: { scaffoldKept: "1" } });
  await choose(page, "AI kit", "Small kit");
  await next(page).click();
  await create(page).click();
  await expect(plan(page)).toBeVisible();
  // Not yet: it would cover "Apply…".
  await expect(page.getByText("Created my-app")).toHaveCount(0);
  await page.getByRole("button", { name: "Skip and open the project" }).click();
  await expect(page.getByText("Created my-app")).toBeVisible();
  await expect(page.getByText("From its tool: README.md")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "my-app" })).toBeVisible();
  expect(await written(page, "docs/RULES.md")).toBeNull();
});

test("clearing the choices doesn't also continue", async ({ page }) => {
  // Without its type, the button would submit the form. It's gone too soon for that, so only
  // this warning would show the mistake.
  const warnings: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("Form submission canceled")) warnings.push(message.text());
  });
  await openForm(page, { library: true, switches: { scaffold: "empty" } });
  await choose(page, "AI kit", "Small kit");
  await next(page).click();
  await create(page).click();
  await set(page, { libraryProblem: "The library's folder is gone." });
  // The form still has the choice, but the library can't be read any more.
  await page.getByRole("button", { name: "Back to the form" }).click();
  await expect(page.getByText("The library can't be read.", { exact: true })).toBeVisible();
  const clear = page.getByRole("button", { name: "Use nothing from the library" });
  await expect(clear).toHaveAttribute("type", "button");
  await clear.click();
  await expect(clear).toBeHidden();
  // It would open after the plan was checked, so wait long enough to see it.
  await page.waitForTimeout(1000);
  await expect(question(page)).toBeHidden();
  expect(warnings).toEqual([]);
  await next(page).click();
  await expect(question(page)).toBeVisible();
});

test("finds choices that use the same path before anything is created", async ({ page }) => {
  await openForm(page, { library: true });
  await choose(page, "AI kit", "Small kit");
  await choose(page, "Spec template", "Rules spec");
  const clash = page.getByText("“Small kit” and “Rules spec” both use docs/RULES.md.");
  await expect(clash).toBeVisible();
  await tryToContinue(page);
  await expect(question(page)).toBeHidden();
  await choose(page, "Spec template", "None");
  await expect(clash).toBeHidden();
  await next(page).click();
  await expect(question(page)).toBeVisible();
  expect(await stored(page, "scaffoldCreated")).toBeNull();
});

test("says if there is no library, or if it can't be used any more", async ({ page }) => {
  await openForm(page);
  await expect(page.getByText("You don't have a library yet.", { exact: false })).toBeVisible();
  await expect(page.getByLabel("AI kit", { exact: true })).toBeHidden();

  await openForm(page, { library: true });
  await choose(page, "AI kit", "Small kit");
  await next(page).click();
  // It stops working while the project is created.
  await set(page, { libraryProblem: "The library's folder is gone." });
  await create(page).click();
  const alert = page.getByRole("alert").filter({ hasText: "my-app was created" });
  await expect(alert).toContainText("The library's folder is gone.");
  await expect(alert).toContainText("Nothing from the library was added");
  await alert.getByRole("button", { name: "Continue without it" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "my-app" })).toBeVisible();
});
