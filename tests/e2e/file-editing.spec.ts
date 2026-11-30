import { expect, test, type Page } from "@playwright/test";

// Mock backend: files are kept in memory (src/lib/ipc/mockFiles.ts), so nothing reloads the
// page. Tests can act as another program that changes a file.

async function openFiles(page: Page) {
  await page.goto("/onboarding");
  await page.getByRole("button", { name: "Get started" }).click();
  await page.getByRole("button", { name: "Add folder" }).click();
  await page.getByRole("button", { name: "Scan 1 folder" }).click();
  await page.getByRole("button", { name: "Import 2 projects" }).click();
  await page.getByRole("grid").getByText("web-app", { exact: true }).click();
  await page.getByRole("tab", { name: "Files" }).click();
  await expect(item(page, "src")).toBeVisible();
}

const item = (page: Page, name: string) =>
  page.getByRole("tree", { name: "Files" }).getByRole("treeitem", { name, exact: true });
const preview = (page: Page, file: string) =>
  page.getByRole("region", { name: `Preview of ${file}` });
const editor = (page: Page, name: string) => page.getByLabel(`Contents of ${name}`);
const saveButton = (page: Page) => page.getByRole("button", { name: "Save", exact: true });
const question = (page: Page) => page.getByRole("alertdialog", { name: "Save your changes?" });

/** Replaces the whole text of package.json, without saving. */
async function edit(page: Page, text = "my changes") {
  await item(page, "package.json").click();
  await expect(editor(page, "package.json")).toContainText("@mock/storefront");
  await editor(page, "package.json").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(text);
  await expect(preview(page, "package.json").getByLabel("Unsaved changes")).toBeVisible();
}

/** Like another program. It happens before DevLab's next file command. */
const changeOutside = (page: Page, change: { file: string; text?: string }) =>
  page.evaluate((value) => {
    localStorage.setItem("devlab.mock.externalChange", value);
  }, JSON.stringify(change));

const expectUnsaved = (page: Page, file: string | null) =>
  expect
    .poll(() => page.evaluate(() => sessionStorage.getItem("devlab.mock.unsaved")))
    .toBe(JSON.stringify(file));

test("edits and saves a file, with the button and the keyboard", async ({ page }) => {
  await openFiles(page);
  await edit(page, "first");
  await expect(
    page.getByRole("tab", { name: /^Files/ }).getByLabel("Unsaved changes"),
  ).toBeVisible();
  await expectUnsaved(page, "package.json"); // so closing the window asks
  await saveButton(page).click();
  await expect(page.getByLabel("Unsaved changes")).toHaveCount(0);
  await expect(saveButton(page)).toBeDisabled();
  await expectUnsaved(page, null);

  // Saving again works, and typing back what was saved isn't a change.
  await editor(page, "package.json").click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("!");
  await page.keyboard.press("ControlOrMeta+s");
  await expect(page.getByLabel("Unsaved changes")).toHaveCount(0);
  await page.keyboard.type("x");
  await expect(saveButton(page)).toBeEnabled();
  await page.keyboard.press("Backspace");
  await expect(saveButton(page)).toBeDisabled();

  await item(page, "data.bin").click();
  await item(page, "package.json").click();
  await expect(editor(page, "package.json")).toHaveText("first!");
});

test("asks before every way of leaving a file with changes", async ({ page }) => {
  await openFiles(page);
  await item(page, "data.bin").click();
  await edit(page);

  const ways: (() => Promise<unknown>)[] = [
    () => item(page, "data.bin").click(),
    () => page.getByRole("tab", { name: "Overview" }).click(),
    () => page.getByRole("link", { name: "Back to projects" }).click(),
    () => page.getByRole("link", { name: "Settings" }).click(),
    () => page.goBack(),
    async () => {
      await page.keyboard.press("Control+k");
      await page.keyboard.type("settings");
      await page.keyboard.press("Enter");
    },
  ];
  for (const leave of ways) {
    await leave();
    await expect(question(page)).toContainText("package.json");
    await question(page).getByRole("button", { name: "Cancel" }).click();
    await expect(question(page)).toBeHidden();
    await expect(editor(page, "package.json")).toHaveText("my changes");
    await expect(page).toHaveURL(/file=package\.json/);
  }

  await item(page, "data.bin").click();
  await question(page).getByRole("button", { name: "Save" }).click();
  await expect(preview(page, "data.bin")).toBeVisible();
  await item(page, "package.json").click();
  await expect(editor(page, "package.json")).toHaveText("my changes");

  await editor(page, "package.json").click();
  await page.keyboard.type("discarded");
  await item(page, "data.bin").click();
  await question(page).getByRole("button", { name: "Discard changes" }).click();
  await expect(preview(page, "data.bin")).toBeVisible();
  await expectUnsaved(page, null);
  await item(page, "package.json").click();
  await expect(editor(page, "package.json")).toHaveText("my changes");
});

test("never overwrites another program's changes without asking", async ({ page }) => {
  await openFiles(page);
  await edit(page);
  await changeOutside(page, { file: "package.json", text: "their changes" });
  await saveButton(page).click();
  const banner = preview(page, "package.json").getByRole("alert");
  await expect(banner).toContainText("Another program changed this file");
  await expect(editor(page, "package.json")).toHaveText("my changes");
  await expect(saveButton(page)).toBeDisabled();
  await editor(page, "package.json").click();
  await page.keyboard.press("ControlOrMeta+s"); // does nothing
  await expect(banner).toBeVisible();

  // Saving while leaving doesn't get around it.
  await item(page, "data.bin").click();
  await question(page).getByRole("button", { name: "Save" }).click();
  await expect(question(page)).toBeHidden();
  await expect(banner).toBeVisible();

  const dialog = page.getByRole("alertdialog");
  await banner.getByRole("button", { name: "Overwrite…" }).click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(editor(page, "package.json")).toHaveText("my changes");

  await banner.getByRole("button", { name: "Reload…" }).click();
  await dialog.getByRole("button", { name: "Discard changes" }).click();
  await expect(editor(page, "package.json")).toHaveText("their changes");
  await expect(banner).toBeHidden();

  // Refreshing finds a change too. This time, overwrite it.
  await editor(page, "package.json").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText("mine again");
  await changeOutside(page, { file: "package.json", text: "theirs again" });
  await page.getByRole("button", { name: "Refresh the files" }).click();
  await expect(banner).toContainText("Another program changed this file");
  await expect(editor(page, "package.json")).toHaveText("mine again");
  await banner.getByRole("button", { name: "Overwrite…" }).click();
  await dialog.getByRole("button", { name: "Overwrite" }).click();
  await expect(banner).toBeHidden();
  await item(page, "data.bin").click();
  await item(page, "package.json").click();
  await expect(editor(page, "package.json")).toHaveText("mine again");
});

test("shows new content by itself if there are no changes", async ({ page }) => {
  await openFiles(page);
  await item(page, "package.json").click();
  await expect(editor(page, "package.json")).toContainText("@mock/storefront");
  await changeOutside(page, { file: "package.json", text: "updated" });
  await page.getByRole("button", { name: "Refresh the files" }).click();
  await expect(editor(page, "package.json")).toHaveText("updated");
  await expect(saveButton(page)).toBeDisabled();
});

test("keeps the text if the file is deleted, or its project goes missing", async ({ page }) => {
  await openFiles(page);
  await edit(page);
  await page.evaluate(() => {
    localStorage.setItem("devlab.mock.missing", "/mock/projects/web-app");
  });
  const refreshProject = async () => {
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Refresh" }).click();
  };
  await refreshProject();
  await expect(page.getByText("Files not available")).toBeVisible();
  await page.getByRole("link", { name: "Settings" }).click();
  await question(page).getByRole("button", { name: "Cancel" }).click();
  await page.evaluate(() => {
    localStorage.removeItem("devlab.mock.missing");
  });
  await refreshProject();
  await expect(editor(page, "package.json")).toHaveText("my changes");

  await changeOutside(page, { file: "package.json" });
  await page.getByRole("button", { name: "Refresh the files" }).click();
  const banner = preview(page, "package.json").getByRole("alert");
  await expect(banner).toContainText("moved or deleted");
  await expect(item(page, "package.json")).toBeHidden();
  await expect(editor(page, "package.json")).toHaveText("my changes");
  await banner.getByRole("button", { name: "Save as a new file…" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Create file" }).click();
  await expect(banner).toBeHidden();
  await expect(item(page, "package.json")).toBeVisible();
  await expect(page.getByLabel("Unsaved changes")).toHaveCount(0);
});

test("edits markdown with a live preview, starting from the README", async ({ page }) => {
  await openFiles(page);
  await page.getByRole("tab", { name: "Overview" }).click();
  await page.getByRole("button", { name: "Edit README.md" }).click();
  const readme = preview(page, "README.md");
  await expect(readme.getByRole("radio", { name: "Split" })).toBeChecked();
  await editor(page, "README.md").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText("# Brand new\n\nHello **there**.");
  await expect(readme.getByRole("heading", { name: "Brand new", exact: true })).toBeVisible();

  const divider = readme.getByRole("separator", { name: "Resize the panes" });
  await divider.focus();
  await page.keyboard.press("ArrowRight");
  await expect(divider).toHaveAttribute("aria-valuenow", "55");

  await readme.getByRole("radio", { name: "Rendered" }).click();
  await expect(readme.getByRole("heading", { name: "Brand new", exact: true })).toBeVisible();
  await page.keyboard.press("ControlOrMeta+s");
  await expect(page.getByLabel("Unsaved changes")).toHaveCount(0);
  await page.getByRole("tab", { name: "Overview" }).click();
  await expect(page.getByRole("heading", { name: "Brand new", exact: true })).toBeVisible();
});

test("says why some files are read-only", async ({ page }) => {
  await openFiles(page);
  await item(page, "src").click();
  await item(page, "main.ts").click();
  await expect(preview(page, "src/main.ts").getByLabel(/doesn't edit this type/)).toBeVisible();
  await expect(saveButton(page)).toHaveCount(0);
  await editor(page, "main.ts").focus();
  await page.keyboard.type("x");
  await expect(page.getByLabel("Unsaved changes")).toHaveCount(0);

  await item(page, "mixed.md").click();
  await expect(preview(page, "mixed.md").getByLabel(/mixes line endings/)).toBeVisible();
  await expect(page.getByRole("radio", { name: "Split" })).toHaveCount(0);
  await expect(saveButton(page)).toHaveCount(0);
});

test("creates, renames and deletes files and folders", async ({ page }) => {
  await openFiles(page);
  const dialog = page.getByRole("dialog");
  const name = dialog.getByLabel("Name");

  // A new folder in "docs", from its menu, and a file in it.
  await item(page, "docs").click({ button: "right" });
  await page.getByRole("menuitem", { name: "New folder…" }).click();
  await expect(dialog).toContainText("In docs/.");
  for (const [bad, problem] of [
    ["a/b", "Names can't contain"],
    ["con.txt", "Windows doesn't allow this name."],
    ["GUIDE.md", "There is already a file or folder with this name."],
  ] as const) {
    await name.fill(bad);
    await page.keyboard.press("Enter");
    await expect(dialog.getByRole("alert")).toContainText(problem);
  }
  await name.fill("notes");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await item(page, "notes").focus();
  await page.getByRole("button", { name: "New file", exact: true }).click();
  await expect(dialog).toContainText("In docs/notes/.");
  await name.fill("todo.md");
  await page.keyboard.press("Enter");
  await expect(preview(page, "docs/notes/todo.md")).toBeVisible();

  // Renaming the folder keeps its file open.
  await item(page, "notes").focus();
  await page.keyboard.press("F2");
  await expect(name).toHaveValue("notes");
  await name.fill("plans");
  await dialog.getByRole("button", { name: "Rename" }).click();
  await expect(preview(page, "docs/plans/todo.md")).toBeVisible();
  await expect(item(page, "todo.md")).toHaveAttribute("aria-selected", "true");

  // Deleting says what goes, and closes the file.
  await item(page, "docs").focus();
  await page.keyboard.press("Delete");
  const confirm = page.getByRole("alertdialog");
  await expect(confirm.getByRole("listitem")).toHaveText("docs/");
  await expect(confirm).toContainText("It contains 2 files and 2 folders");
  await expect(confirm).toContainText("a git repository of its own");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(item(page, "docs")).toBeFocused();
  await page.keyboard.press("Delete");
  await confirm.getByRole("button", { name: /^Move to (Recycle Bin|Trash)$/ }).click();
  await expect(confirm).toBeHidden();
  await expect(item(page, "docs")).toBeHidden();
  await expect(page.getByText("No file open")).toBeVisible();
});

test("protects unsaved changes, links and files that can't be recycled", async ({ page }) => {
  await openFiles(page);
  await edit(page);
  await item(page, "package.json").focus();
  for (const key of ["F2", "Delete"]) {
    await page.keyboard.press(key);
    await expect(
      page.getByText("Save or discard your changes to package.json first").first(),
    ).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
  }

  const link = item(page, "outside (link)");
  await link.click({ button: "right" });
  for (const name of [/^Rename/, /^Move to/, /^Show in/]) {
    await expect(page.getByRole("menuitem", { name })).toHaveAttribute("aria-disabled", "true");
  }
  await page.keyboard.press("Escape");

  await page.evaluate(() => {
    localStorage.setItem("devlab.mock.noTrash", "1");
  });
  await item(page, "data.bin").focus();
  await page.keyboard.press("Delete");
  const confirm = page.getByRole("alertdialog");
  await confirm.getByRole("button", { name: /^Move to/ }).click();
  await expect(confirm.getByRole("alert")).toContainText("nothing was deleted");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(item(page, "data.bin")).toBeVisible();
});
