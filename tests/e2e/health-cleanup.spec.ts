import { expect, test, type Page } from "@playwright/test";

// Cleaning up build folders (SPEC-phase-7.md §5), with the mocked measuring and trash
// (src/lib/ipc/mockHealth.ts). Both mock projects are active or recent, and their build
// folders are api/bin, api/obj, web-app/node_modules and web-app/dist.

const TRASH = /Recycle Bin|Trash/;

async function openCleanup(page: Page, setup: Record<string, string> = {}, measure = true) {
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
  if (measure) {
    await page.getByRole("button", { name: "Measure all" }).click();
    await expect(page.getByText(/Measured 2 projects/)).toBeVisible();
  }
  await page.getByRole("radio", { name: "Cleanup" }).check();
}

const table = (page: Page) =>
  page.getByRole("table", { name: "Build folders that can be cleaned up" });
const folderRows = (page: Page) => table(page).locator("tbody tr");
const row = (page: Page, folder: string) =>
  page.getByRole("checkbox", { name: `Clean up ${folder}`, exact: true });

/** Lists the folders of every project, whatever its activity. */
async function showAll(page: Page) {
  await page.getByRole("checkbox", { name: "Active" }).check();
  await page.getByRole("checkbox", { name: "Recent" }).check();
  await expect(folderRows(page)).toHaveCount(4);
}

/** Checks only these folders. */
async function checkOnly(page: Page, folders: string[]) {
  await page.getByRole("checkbox", { name: "Check all" }).uncheck();
  await expect(page.getByRole("button", { name: "Clean up…" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  for (const folder of folders) await row(page, folder).check();
}

test("moves only the checked folders, after a confirmation that lists them", async ({ page }) => {
  await openCleanup(page);
  // Only dormant and stale projects at first.
  await expect(page.getByText("No build folders match")).toBeVisible();
  await showAll(page);
  await checkOnly(page, ["api/bin"]);
  await expect(page.getByText(/^1 folder checked/)).toBeVisible();
  await page.getByRole("button", { name: "Clean up…" }).click();

  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText(/Move 1 build folder to the (Recycle Bin|Trash)\?/);
  const listed = dialog.getByRole("list", { name: "Folders to move" });
  await expect(listed.getByRole("listitem")).toHaveCount(1);
  await expect(listed).toContainText("api/bin (");
  // Cancel changes nothing.
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(folderRows(page)).toHaveCount(4);

  await page.getByRole("button", { name: "Clean up…" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: TRASH }).click();
  await expect(page.getByText(/Moved 1 build folder to the .*, freeing .*B$/)).toBeVisible();
  // Measured again: only the moved folder is gone.
  await expect(folderRows(page)).toHaveCount(3);
  await expect(row(page, "api/bin")).toHaveCount(0);
  await expect(row(page, "api/obj")).toBeVisible();
});

test("measures again after a cleanup that was confirmed on the second try", async ({ page }) => {
  await openCleanup(page);
  await showAll(page);
  await checkOnly(page, ["api/obj", "web-app/dist"]);
  await page.getByRole("button", { name: "Clean up…" }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("alertdialog")).toBeHidden();
  await page.getByRole("button", { name: "Clean up…" }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("alertdialog").getByRole("button", { name: TRASH }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText(/Moved 2 build folders/)).toBeVisible();
  await expect(folderRows(page)).toHaveCount(2);
  await expect(row(page, "api/bin")).toBeVisible();
  await expect(row(page, "web-app/node_modules")).toBeVisible();
});

test("filters by activity, folder name and size", async ({ page }) => {
  await openCleanup(page);
  await showAll(page);
  await page
    .getByRole("group", { name: "Folders" })
    .getByRole("checkbox", { name: "bin" })
    .uncheck();
  await expect(folderRows(page)).toHaveCount(3);
  await expect(row(page, "api/bin")).toHaveCount(0);
  await page.getByRole("combobox", { name: "Size" }).click();
  await page.getByRole("option", { name: "1 GB or more" }).click();
  await expect(folderRows(page)).toHaveCount(1);
  await expect(row(page, "web-app/node_modules")).toBeVisible();
  await page.getByRole("checkbox", { name: "Active" }).uncheck();
  await expect(page.getByText("No build folders match")).toBeVisible();
});

test("keeps folders that git tracks or that can't be moved, and says why", async ({ page }) => {
  await openCleanup(page, {
    "devlab.mock.cleanTracked": "/mock/projects/api/bin",
    "devlab.mock.cleanFails": "/mock/projects/api/obj",
  });
  await showAll(page);
  await checkOnly(page, ["api/bin", "api/obj"]);
  await page.getByRole("button", { name: "Clean up…" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByRole("list", { name: "Folders to move" })).toContainText("api/obj");
  await expect(dialog.getByRole("list", { name: "Folders that stay" })).toContainText(
    "api/bin: Git tracks files in it",
  );
  await dialog.getByRole("button", { name: TRASH }).click();
  await expect(page.getByText(/Moved 0 build folders.*Some couldn't be moved/)).toBeVisible();
  const stayed = page.getByRole("alert").filter({ hasText: "These stayed where they are" });
  await expect(stayed).toContainText("api/bin: Git tracks files in it");
  await expect(stayed).toContainText("api/obj: Couldn't move this");
  await expect(folderRows(page)).toHaveCount(4);
});

test("moving can be cancelled before the next folder", async ({ page }) => {
  await openCleanup(page);
  await showAll(page);
  await page.getByRole("button", { name: "Clean up…" }).click();
  await page.evaluate(() => {
    localStorage.setItem("devlab.mock.healthSlow", "1500");
  });
  await page.getByRole("alertdialog").getByRole("button", { name: TRASH }).click();
  await expect(page.getByRole("status").filter({ hasText: "Moving…" })).toBeVisible();
  // Nothing else can start meanwhile.
  await expect(page.getByRole("button", { name: "Measure all" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText(/Then it was cancelled/)).toBeVisible();
  // At most the folder that was moving when Cancel came is gone.
  await expect(folderRows(page)).toHaveCount(3);
});

test("offers to measure projects that match but have no size yet", async ({ page }) => {
  await openCleanup(page, {}, false);
  await page.getByRole("checkbox", { name: "Active" }).check();
  await page.getByRole("checkbox", { name: "Recent" }).check();
  await expect(page.getByText("2 matching projects aren't measured yet.")).toBeVisible();
  await page.getByRole("button", { name: "Measure them" }).click();
  await expect(folderRows(page)).toHaveCount(4);
  await expect(page.getByText(/measured yet/)).toHaveCount(0);
});
