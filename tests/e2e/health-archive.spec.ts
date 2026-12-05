import { expect, test, type Page } from "@playwright/test";

// Archiving from the Triage view (SPEC-phase-7.md §8). Mock backend: "Choose…" picks
// /mock/projects/archive, inside the scan root. Nothing on disk changes in the mock.

async function openTriage(page: Page, setup: Record<string, string> = {}) {
  await page.goto("/onboarding");
  await expect(page.getByRole("button", { name: "Get started" })).toBeVisible();
  await page.evaluate((values) => {
    for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value);
  }, setup);
  await page.getByRole("button", { name: "Get started" }).click();
  await page.getByRole("button", { name: "Add folder" }).click();
  await page.getByRole("button", { name: "Scan 1 folder" }).click();
  await page.getByRole("button", { name: "Import 2 projects" }).click();
  await expect(
    page.getByRole("grid", { name: "Projects" }).getByText("web-app", { exact: true }),
  ).toBeVisible();
  // Right after the import a click can get lost while the app settles, so click again.
  await expect(async () => {
    await page.getByRole("link", { name: "Health" }).click();
    await expect(page.getByRole("heading", { name: "Health", level: 1 })).toBeVisible({
      timeout: 2_000,
    });
  }).toPass();
}

const table = (page: Page) => page.getByRole("table", { name: "Projects by bucket" });
const row = (page: Page, name: string) =>
  table(page)
    .getByRole("row")
    .filter({ has: page.getByRole("link", { name, exact: true }) });
const dialog = (page: Page) => page.getByRole("dialog");
const archived = (page: Page) =>
  page.getByRole("group", { name: "Buckets" }).getByRole("button", { name: /^Archived/ });

async function startArchiving(page: Page, name: string, way: string) {
  await page.getByRole("button", { name: `Archive ${name}` }).click();
  await dialog(page)
    .getByRole("radio", { name: new RegExp(`^${way}`) })
    .check();
}

test("marks a project as archived, and unarchives it", async ({ page }) => {
  await openTriage(page);
  await page.getByRole("button", { name: "Archive api" }).click();
  // Marking is the first choice, and needs no folder and no confirmation.
  await expect(dialog(page).getByRole("radio", { name: /^Mark as archived/ })).toBeChecked();
  await dialog(page).getByRole("button", { name: "Mark as archived" }).click();
  await expect(page.getByText("Marked api as archived")).toBeVisible();
  await expect(archived(page)).toContainText("1");
  await expect(row(page, "api")).toContainText("Archived");
  await expect(row(page, "api")).toContainText("Marked on");

  await page.getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("grid", { name: "Projects" }).getByText("Archived")).toBeVisible();
  await page.getByRole("link", { name: "Health" }).click();
  await page.getByRole("button", { name: "Unarchive api" }).click();
  await expect(page.getByText("Unarchived api")).toBeVisible();
  await expect(archived(page)).toContainText("0");
});

test("moves a project to the archive folder after a confirmation", async ({ page }) => {
  await openTriage(page);
  await startArchiving(page, "web-app", "Move");
  const check = dialog(page).getByRole("button", { name: "Check…" });
  await expect(check).toHaveAttribute("aria-disabled", "true");
  await dialog(page).getByRole("button", { name: "Choose…" }).click();
  await expect(dialog(page)).toContainText("/mock/projects/archive");
  await check.click();

  const confirm = page.getByRole("alertdialog", { name: "Move web-app?" });
  await expect(confirm.getByRole("list", { name: "Destination" })).toHaveText(
    "/mock/projects/archive/web-app",
  );
  await expect(confirm.getByRole("list", { name: "Project folder" })).toHaveText(
    "/mock/projects/web-app",
  );
  await confirm.getByRole("button", { name: "Move" }).click();
  await expect(page.getByText("Archived web-app")).toBeVisible();
  await expect(row(page, "web-app")).toContainText("/mock/projects/archive/web-app");
  await expect(row(page, "web-app")).toContainText("Moved on");
});

test("zips a project, can be cancelled first, and leaves out build folders", async ({ page }) => {
  await openTriage(page, { "devlab.mock.archiveSlow": "4000" });
  await startArchiving(page, "web-app", "Zip");
  await dialog(page).getByRole("button", { name: "Choose…" }).click();
  await dialog(page).getByRole("button", { name: "Check…" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Zip web-app and move it?" });
  await expect(confirm.getByRole("list", { name: "Left out" }).getByRole("listitem")).toHaveText([
    "node_modules",
    "dist",
  ]);
  await expect(confirm).toContainText("/mock/projects/archive/web-app.zip");
  await confirm.getByRole("button", { name: "Zip and move" }).click();

  await expect(dialog(page).getByRole("progressbar", { name: "Archiving" })).toBeVisible();
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  await expect(dialog(page).getByRole("alert")).toHaveText("Archiving was cancelled.");

  await page.evaluate(() => {
    localStorage.removeItem("devlab.mock.archiveSlow");
  });
  await dialog(page).getByRole("button", { name: "Check…" }).click();
  await page.getByRole("button", { name: "Zip and move" }).click();
  await expect(page.getByText("Archived web-app")).toBeVisible();
  await expect(row(page, "web-app")).toContainText("to /mock/projects/archive/web-app.zip");
});

test("says why a project can't be moved or zipped", async ({ page }) => {
  await openTriage(page, {
    "devlab.mock.archiveOtherDrive": "1",
    "devlab.mock.archiveLinks": "/mock/projects/web-app",
  });
  await startArchiving(page, "web-app", "Move");
  await dialog(page).getByRole("button", { name: "Choose…" }).click();
  await dialog(page).getByRole("button", { name: "Check…" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("on another drive");

  await dialog(page).getByRole("radio", { name: /^Zip/ }).check();
  await expect(dialog(page).getByRole("alert")).toBeHidden();
  await dialog(page).getByRole("button", { name: "Check…" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("links, which a zip can't keep");
  await expect(dialog(page).getByRole("alert")).toContainText("src/shared");
  await expect(page.getByRole("alertdialog")).toBeHidden();
});
