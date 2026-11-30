import { expect, test, type Page } from "@playwright/test";

// Mock backend: "web-app" is a repository with uncommitted changes, last changed 2 hours
// ago. "api" isn't a repository; its newest file is 10 days old, its folder 40 days.

async function importFirstFolder(page: Page) {
  await page.goto("/onboarding");
  await page.getByRole("button", { name: "Get started" }).click();
  await page.getByRole("button", { name: "Add folder" }).click();
  await page.getByRole("button", { name: "Scan 1 folder" }).click();
  await page.getByRole("button", { name: "Import 2 projects" }).click();
  await expect(page.getByRole("grid", { name: "Projects" })).toBeVisible();
}

const row = (page: Page, name: string) =>
  page.getByRole("row").filter({ has: page.getByRole("checkbox", { name: `Select ${name}` }) });

test("shows git, activity and status right after the import, and filters by them", async ({
  page,
}) => {
  await importFirstFolder(page);

  const web = row(page, "web-app");
  await expect(web.getByText("feature/login")).toBeVisible();
  await expect(web.getByText("↑2")).toBeVisible();
  await expect(web.getByText("2h ago")).toBeVisible();
  await expect(web.getByText("Active", { exact: true })).toBeVisible();

  const api = row(page, "api");
  await expect(api.getByRole("img", { name: "Not a repository" })).toBeVisible();
  await expect(api.getByText("10d ago")).toBeVisible(); // the newest file, not the folder
  await expect(api.getByText("Recent", { exact: true })).toBeVisible();

  const uncommitted = page.getByRole("button", { name: "Uncommitted" });
  await uncommitted.click();
  await expect(uncommitted).toHaveAttribute("aria-pressed", "true");
  await expect(api).toBeHidden();
  await page.getByRole("button", { name: "Reset filters" }).click();

  await page.getByRole("button", { name: "Status", exact: true }).first().click();
  await page.getByRole("menuitemcheckbox", { name: "Recent" }).click();
  await page.keyboard.press("Escape");
  await expect(web).toBeHidden();
  await expect(api).toBeVisible();
});

test("status settings are checked, saved and used", async ({ page }) => {
  await importFirstFolder(page);
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("link", { name: "Activity" }).click();

  const save = page.getByRole("button", { name: "Save" });
  await page.getByLabel("Active", { exact: true }).fill("40");
  await expect(page.getByRole("alert")).toHaveText(
    "Each number must be larger than the one before it.",
  );
  await expect(save).toBeDisabled();

  await page.getByLabel("Active", { exact: true }).fill("2");
  await page.getByLabel("Recent", { exact: true }).fill("5");
  await page.getByLabel("Dormant", { exact: true }).fill("8");
  await save.click();
  await expect(page.getByText("Status settings saved")).toBeVisible();

  const background = page.getByRole("checkbox", { name: "Refresh in the background" });
  await expect(background).toBeChecked();
  await background.click();
  await expect(background).not.toBeChecked();

  await page.getByRole("link", { name: "Projects", exact: true }).click();
  await expect(row(page, "api").getByText("Stale", { exact: true })).toBeVisible();
});

test("refreshes one project from its menu", async ({ page }) => {
  await importFirstFolder(page);
  await page.getByRole("button", { name: "Actions for api" }).click();
  await page.getByRole("menuitem", { name: "Refresh" }).click();
  await expect(page.getByText("Refreshed api")).toBeVisible();
  await expect(row(page, "api").getByText("ASP.NET Core")).toBeVisible();
});

test("without git, hides git features and says so once", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("devlab.mock.noGit", "1");
  });
  await importFirstFolder(page);

  await expect(page.getByText("Git isn't installed", { exact: false })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Git" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Uncommitted" })).toBeHidden();
  await expect(row(page, "web-app").getByText("10d ago")).toBeVisible(); // from its files

  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.getByText("Git isn't installed", { exact: false })).toBeHidden();
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("link", { name: "Projects", exact: true }).click();
  await expect(page.getByRole("grid", { name: "Projects" })).toBeVisible();
  await expect(page.getByText("Git isn't installed", { exact: false })).toBeHidden();
});
