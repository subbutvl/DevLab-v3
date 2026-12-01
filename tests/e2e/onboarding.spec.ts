import { expect, test } from "@playwright/test";

// Runs against the mock backend (src/lib/ipc/mock.ts): no scan roots at first; the first
// "Add folder" adds /mock/projects, which holds "web-app" (node) and "api" (.NET).

test("first run: add a folder, scan, review and import", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.getByRole("heading", { name: "Welcome to DevLab" })).toBeVisible();
  await expect(page.getByText("Everything stays on this machine")).toBeVisible();

  await page.getByRole("button", { name: "Get started" }).click();
  await expect(page.getByRole("button", { name: "Scan" })).toBeDisabled();
  await page.getByRole("button", { name: "Add folder" }).click();
  await expect(page.getByText("/mock/projects")).toBeVisible();

  await page.getByRole("button", { name: "Scan 1 folder" }).click();
  await expect(page.getByText("Found 2 new projects")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Import web-app" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Import api" })).toBeChecked();

  await page.getByRole("checkbox", { name: "Import api" }).click();
  await page.getByRole("button", { name: "Import 1 project" }).click();

  await expect(page).toHaveURL(/\/projects$/);
  await expect(page.getByText("1 project · scanned just now")).toBeVisible();
  const row = page.getByRole("row").filter({ hasText: "web-app" });
  await expect(row).toBeVisible();
  await expect(row.getByText("New", { exact: true })).toBeVisible();
  await expect(row.getByText("A mock project for the browser build.")).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "api" })).toHaveCount(0);
});

test("settings: rescan finds the skipped project; removing a root asks first", async ({ page }) => {
  await page.goto("/onboarding");
  await page.getByRole("button", { name: "Get started" }).click();
  await page.getByRole("button", { name: "Add folder" }).click();
  await page.getByRole("button", { name: "Scan 1 folder" }).click();
  await page.getByRole("checkbox", { name: "Import api" }).click();
  await page.getByRole("button", { name: "Import 1 project" }).click();
  await expect(page).toHaveURL(/\/projects$/);

  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("link", { name: "Scan roots" }).click();
  const rootRow = page.getByRole("row").filter({ hasText: "/mock/projects" });
  await expect(rootRow.getByRole("cell", { name: "1", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Scan and import…" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Found 1 new project")).toBeVisible();
  await dialog.getByRole("button", { name: "Import 1 project" }).click();
  await expect(dialog).toBeHidden();
  await expect(rootRow.getByRole("cell", { name: "2", exact: true })).toBeVisible();

  await rootRow.getByRole("button", { name: "Remove /mock/projects" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(
    confirm.getByText("Folders on disk are not touched.", { exact: false }),
  ).toBeVisible();
  await confirm.getByRole("button", { name: "Keep projects" }).click();
  await expect(page.getByText("No folders yet.")).toBeVisible();

  await page.getByRole("link", { name: "Projects", exact: true }).click();
  // The sidebar has the same text for screen readers.
  await expect(page.getByRole("main").getByText("2 projects", { exact: true })).toBeVisible();
});
