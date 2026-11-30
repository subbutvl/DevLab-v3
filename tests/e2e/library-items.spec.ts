import { expect, test, type Page } from "@playwright/test";

// Mock backend (src/lib/ipc/mockLibrary.ts): "Open a library…" uses one with two items, and
// one whose details aren't valid. Fake secrets are put together here, because no complete
// one may be in the repository.

const FAKE_TOKEN = ["gh", "p_", "aB3dE5fG7hJ9kL2mN4pQ6rS8tV1wX3yZ5aB7"].join("");

async function openLibrary(page: Page, switches: Record<string, string> = {}) {
  await page.goto("/onboarding");
  await set(page, switches);
  await page.getByRole("button", { name: "Get started" }).click();
  await page.getByRole("button", { name: "Add folder" }).click();
  await page.getByRole("button", { name: "Scan 1 folder" }).click();
  await page.getByRole("button", { name: "Import 2 projects" }).click();
  await page.getByRole("link", { name: "Library" }).click();
  await view(page, "My library").click();
  await expect(page.getByRole("heading", { name: "Set up your library" })).toBeVisible();
}

const set = (page: Page, switches: Record<string, string>) =>
  page.evaluate((values) => {
    for (const [key, value] of Object.entries(values)) {
      localStorage.setItem(`devlab.mock.${key}`, value);
    }
  }, switches);

async function openExisting(page: Page, switches: Record<string, string> = {}) {
  await openLibrary(page, switches);
  await page.getByRole("button", { name: "Open a library…" }).click();
  await expect(items(page)).toBeVisible();
}

const view = (page: Page, name: string) => page.getByRole("radio", { name });
const items = (page: Page) => page.getByRole("grid", { name: "Library items" });
const item = (page: Page, name: string) => items(page).getByRole("row").filter({ hasText: name });
const pane = (page: Page) => page.getByRole("region", { name: "Item", exact: true });
const dialog = (page: Page) => page.getByRole("dialog");
const discard = (page: Page) => page.getByRole("alertdialog", { name: "Discard your changes?" });
const stored = (page: Page, key: string) =>
  page.evaluate((name) => sessionStorage.getItem(`devlab.mock.${name}`), key);

/** Replaces the text in the dialog's editor. */
async function editText(page: Page, label: string, text: string) {
  await dialog(page).getByLabel(`Contents of ${label}`).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(text);
}

/** Opens the dialog that adds the CLAUDE.md of web-app. */
async function startAdding(page: Page) {
  await view(page, "Found files").click();
  const files = page.getByRole("grid", { name: "AI context files" });
  await files.getByRole("row").filter({ hasText: "CLAUDE.md" }).click();
  await page.getByRole("button", { name: "Add to library…" }).click();
  await expect(dialog(page).getByLabel("Contents of CLAUDE.md")).toContainText("Rules for");
}

test("creates a library, and adds a found file to it", async ({ page }) => {
  await openLibrary(page);
  await page.getByRole("button", { name: "Create in an empty folder…" }).click();
  await expect(page.getByText("Your library is empty")).toBeVisible();
  await expect(page.getByText("/mock/Documents/my-library")).toBeVisible();

  await startAdding(page);
  await expect(dialog(page).getByLabel("Name")).toHaveValue("CLAUDE from web-app");
  await expect(dialog(page)).toContainText("No known kinds of secrets were found.");
  await dialog(page).getByLabel("Name").fill("");
  await expect(dialog(page)).toContainText("Enter a name.");
  await expect(dialog(page).getByRole("button", { name: "Add" })).toBeDisabled();
  await dialog(page).getByLabel("Name").fill("Web rules");
  await dialog(page).getByLabel("Tags").fill("web, react");
  await dialog(page).getByRole("button", { name: "Add" }).click();
  await expect(page.getByText("Added Web rules to the library")).toBeVisible();
  const added = await stored(page, "added");
  expect(added).toContain('"slug":"web-rules"');
  expect(added).toContain('"fileName":"CLAUDE.md"');
  expect(added).toContain("# Rules for the web app");

  // The name is taken now. Nothing is lost, and another name works.
  await page.getByRole("button", { name: "Add to library…" }).click();
  await dialog(page).getByLabel("Name").fill("web RULES");
  await dialog(page).getByRole("button", { name: "Add" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("already an item");
  await dialog(page).getByLabel("Name").fill("Other rules");
  await dialog(page).getByRole("button", { name: "Add" }).click();
  await expect(dialog(page)).toHaveCount(0);

  await view(page, "My library").click();
  await item(page, "Web rules").click();
  await expect(pane(page).getByRole("heading", { name: "Rules for the web app" })).toBeVisible();
  await expect(pane(page)).toContainText("react · web");
});

test("stops secrets, and needs a new confirmation after each change", async ({ page }) => {
  await openExisting(page);
  await startAdding(page);
  const add = dialog(page).getByRole("button", { name: "Add" });
  const confirm = dialog(page).getByRole("checkbox", { name: /None of these is a secret/ });

  await editText(page, "CLAUDE.md", `# Rules\n\nUse ${FAKE_TOKEN} here.`);
  await expect(dialog(page).getByRole("alert")).toContainText("1 possible secret");
  const findings = dialog(page).getByRole("list", { name: "Possible secrets" });
  await expect(findings).toContainText("Line 3GitHub token");
  await expect(findings).not.toContainText(FAKE_TOKEN.slice(0, 8));
  await expect(add).toBeDisabled();
  await confirm.click();
  await expect(add).toBeEnabled();

  // Any change, also in the details, needs a new confirmation.
  await dialog(page).getByLabel("Description").fill("New");
  await expect(confirm).not.toBeChecked();
  await expect(add).toBeDisabled();
  // Also by pressing Enter in a field.
  await dialog(page).getByLabel("Description").press("Enter");
  expect(await stored(page, "added")).toBeNull();

  // The details are checked too.
  await editText(page, "CLAUDE.md", "# Rules");
  await expect(dialog(page)).toContainText("No known kinds of secrets were found.");
  await dialog(page).getByLabel("Description").fill(`Uses ${FAKE_TOKEN}`);
  await expect(findings).toContainText("DetailsGitHub token");
  await expect(add).toBeDisabled();
  await dialog(page).getByLabel("Description").fill("Safe");
  await add.click();
  await expect(page.getByText(/^Added .* to the library/)).toBeVisible();
  expect(await stored(page, "added")).not.toContain(FAKE_TOKEN);
});

test("shows the findings and the buttons in the smallest window", async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 600 });
  await openExisting(page);
  await startAdding(page);
  await editText(
    page,
    "CLAUDE.md",
    `${FAKE_TOKEN}
`.repeat(20),
  );
  await expect(dialog(page).getByRole("alert")).toContainText("20 possible secrets");
  const edge = await dialog(page).boundingBox();
  for (const part of [
    dialog(page).getByRole("checkbox"),
    dialog(page).getByRole("button", { name: "Add" }),
    dialog(page).getByLabel("Name"),
  ]) {
    const box = await part.boundingBox();
    if (!edge || !box) throw new Error("Not visible");
    expect(box.y).toBeGreaterThanOrEqual(edge.y);
    expect(box.y + box.height).toBeLessThanOrEqual(edge.y + edge.height);
  }
});

test("asks before work is lost, also when leaving the page", async ({ page }) => {
  await openExisting(page);
  await startAdding(page);
  // Nothing has changed yet.
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add to library…" })).toBeFocused();

  await page.getByRole("button", { name: "Add to library…" }).click();
  await dialog(page).getByLabel("Name").fill("My work");
  await expect.poll(() => stored(page, "unsaved")).toBe('"My work"');
  await page.keyboard.press("Escape");
  await discard(page).getByRole("button", { name: "Cancel" }).click();
  await expect(dialog(page).getByLabel("Name")).toHaveValue("My work");

  // Another page, as from the tray.
  await page.evaluate(
    `window.dispatchEvent(new CustomEvent("devlab-mock-event", { detail: ["menu://action", "settings"] }))`,
  );
  await discard(page).getByRole("button", { name: "Cancel" }).click();
  await expect(dialog(page).getByLabel("Name")).toHaveValue("My work");
  await expect(page).toHaveURL(/\/library/);
  await page.evaluate(
    `window.dispatchEvent(new CustomEvent("devlab-mock-event", { detail: ["menu://action", "settings"] }))`,
  );
  await discard(page).getByRole("button", { name: "Discard" }).click();
  await expect(page).toHaveURL(/\/settings/);
  await expect.poll(() => stored(page, "unsaved")).toBe("null");
  expect(await stored(page, "added")).toBeNull();
});

test("shows, searches and edits items", async ({ page }) => {
  await openExisting(page);
  await expect(item(page, "broken")).toContainText("Not valid");
  const search = page.getByRole("searchbox", { name: "Search the library" });
  await search.fill("REACT apps");
  await expect(items(page).getByRole("row")).toHaveCount(1);
  await item(page, "Web rules").click();
  // A link to a file can't work here, so it's text.
  await expect(pane(page).getByText("the guide")).toBeVisible();
  await expect(pane(page).getByRole("button", { name: "the guide" })).toHaveCount(0);

  await pane(page).getByRole("button", { name: "Edit…" }).click();
  await expect(dialog(page).getByRole("combobox", { name: "Type" })).toBeDisabled();
  await dialog(page).getByLabel("Name").fill("Better rules");
  await editText(page, "CLAUDE.md", `# Better\n\n${FAKE_TOKEN}`);
  const save = dialog(page).getByRole("button", { name: "Save" });
  await expect(save).toBeDisabled(); // the same check as for new items
  await editText(page, "CLAUDE.md", "# Better\n");
  await save.click();
  await expect(page.getByText("Saved Web rules")).toBeVisible();
  await expect(pane(page).getByRole("heading", { name: "Better", exact: true })).toBeVisible();
  const details = await stored(page, "saved:items/rules/web-rules/item.json");
  expect(details).toContain('"name": "Better rules"');
  expect(details).toContain('"future": "kept"'); // fields that this version doesn't know

  // Scripts can be listed, but not edited.
  await pane(page).getByRole("combobox", { name: "File" }).click();
  await page.getByRole("option", { name: "run.sh" }).click();
  await expect(pane(page)).toContainText("echo no");
  await expect(pane(page).getByRole("button", { name: "Edit…" })).toBeDisabled();
});

test("never overwrites what another program changed", async ({ page }) => {
  await openExisting(page);
  await item(page, "Web rules").click();
  await pane(page).getByRole("button", { name: "Edit…" }).click();
  await editText(page, "CLAUDE.md", "# Mine\n");
  const path = "items/rules/web-rules/CLAUDE.md";
  await set(page, { libraryExternal: JSON.stringify({ path, text: "# Theirs\n" }) });
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("changed by another program");
  // The text is still there, and nothing was saved.
  await expect(dialog(page).getByLabel("Contents of CLAUDE.md")).toContainText("# Mine");
  expect(await stored(page, `saved:${path}`)).toBeNull();
});

test("goes on if only the text could be saved", async ({ page }) => {
  await openExisting(page);
  await item(page, "Web rules").click();
  await pane(page).getByRole("button", { name: "Edit…" }).click();
  await dialog(page).getByLabel("Name").fill("New name");
  await editText(page, "CLAUDE.md", "# New text\n");
  await set(page, { libraryDetailsFail: "1" });
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("Couldn't save the file.");
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(item(page, "New name")).toBeVisible();
});

test("only reads MCP settings when asked", async ({ page }) => {
  await openExisting(page);
  await item(page, "Tools").click();
  await expect(pane(page)).toContainText("This file can contain keys");
  await expect(pane(page).getByRole("button", { name: "Edit…" })).toBeDisabled();
  await view(page, "History").click();
  await expect(pane(page)).toContainText("This file can contain keys");
  await view(page, "Content").click();
  await pane(page).getByRole("button", { name: "Show", exact: true }).click();
  await expect(pane(page)).toContainText("library-key-456");

  // In the found files too, adding one needs "Show" first.
  await view(page, "Found files").click();
  const files = page.getByRole("grid", { name: "AI context files" });
  await files.getByRole("row").filter({ hasText: ".mcp.json" }).click();
  await expect(page.getByRole("button", { name: "Add to library…" })).toHaveCount(0);
  await page.getByRole("button", { name: "Show", exact: true }).click();
  await expect(page.getByRole("button", { name: "Add to library…" })).toBeEnabled();
});

test("shows the history of a file", async ({ page }) => {
  await openExisting(page);
  await item(page, "Web rules").click();
  await view(page, "History").click();
  await expect(pane(page)).toContainText("After 1");
  await pane(page)
    .getByRole("button", { name: /Add the rules/ })
    .click();
  await expect(pane(page)).toContainText("After 2");
  await item(page, "broken").click();
  await view(page, "History").click();
  await expect(pane(page)).toContainText("No history yet");
});

test("deletes an item only after a confirmation", async ({ page }) => {
  await openExisting(page);
  await item(page, "Web rules").click();
  const button = pane(page).getByRole("button", { name: "Delete Web rules" });
  const question = page.getByRole("alertdialog");
  await button.click();
  await expect(question.getByRole("list")).toContainText("items/rules/web-rules/");
  await expect(question.getByRole("list")).toContainText("run.sh");
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(button).toBeFocused();

  await set(page, { libraryNoTrash: "1" });
  await button.click();
  await question.getByRole("button", { name: /^Move to/ }).click();
  await expect(page.getByText("Couldn't delete the item")).toBeVisible();
  await expect(item(page, "Web rules")).toBeVisible();
  await page.evaluate(() => {
    localStorage.removeItem("devlab.mock.libraryNoTrash");
  });
  await button.click();
  await question.getByRole("button", { name: /^Move to/ }).click();
  await expect(item(page, "Web rules")).toHaveCount(0);
});

test("can be cancelled, forgotten, and explains problems", async ({ page }) => {
  await openLibrary(page, { libraryCancel: "1" });
  await page.getByRole("button", { name: "Create in an empty folder…" }).click();
  await expect(page.getByRole("button", { name: "Open a library…" })).toBeEnabled();
  await expect(page.getByRole("heading", { name: "Set up your library" })).toBeVisible();

  // Without a library, files can't be added.
  await view(page, "Found files").click();
  const files = page.getByRole("grid", { name: "AI context files" });
  await files.getByRole("row").filter({ hasText: "CLAUDE.md" }).click();
  await expect(page.getByRole("button", { name: "Add to library…" })).toBeDisabled();

  await page.evaluate(() => {
    localStorage.removeItem("devlab.mock.libraryCancel");
  });
  await view(page, "My library").click();
  await page.getByRole("button", { name: "Open a library…" }).click();
  await expect(items(page)).toBeVisible();
  await set(page, { libraryProblem: "The library's folder is gone." });
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByRole("alert")).toContainText("The library's folder is gone.");
  await page.evaluate(() => {
    localStorage.removeItem("devlab.mock.libraryProblem");
  });
  await page.getByRole("button", { name: "Refresh" }).click();
  await page.getByRole("button", { name: "Use another library" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Stop using it" }).click();
  await expect(page.getByRole("heading", { name: "Set up your library" })).toBeVisible();
});
