import { expect, test, type Page } from "@playwright/test";

// A project's Health tab (SPEC-phase-7.md §11). Mock backend: web-app is an npm git
// repository with 2 commits only here and 3 uncommitted files; api is a .NET project that
// isn't a git repository. Nothing runs and nothing moves for real.

async function openHealthTab(page: Page, name = "web-app", setup: Record<string, string> = {}) {
  await page.goto("/onboarding");
  await page.evaluate((values) => {
    for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value);
  }, setup);
  await page.getByRole("button", { name: "Get started" }).click();
  await page.getByRole("button", { name: "Add folder" }).click();
  await page.getByRole("button", { name: "Scan 1 folder" }).click();
  await page.getByRole("button", { name: "Import 2 projects" }).click();
  await page.getByRole("grid").getByText(name, { exact: true }).click();
  await page.getByRole("tab", { name: "Health" }).click();
  await expect(tab(page)).toBeVisible();
}

const tab = (page: Page) => page.getByRole("tabpanel", { name: "Health" });
const panel = (page: Page, name: string) => tab(page).getByRole("region", { name, exact: true });

test("explains the score and what at risk means", async ({ page }) => {
  await openHealthTab(page);
  const triage = panel(page, "Triage");
  await expect(triage).toContainText("Score 55 / 100");
  await expect(triage).toContainText("2 commits only here");
  await expect(triage).toContainText("−25");
  await expect(triage).toContainText("It isn't called at risk because it's worked on lately.");

  const guide = triage.getByText("What “at risk” and the score mean");
  await guide.click();
  const weights = triage.getByRole("table", { name: "Points off for each finding" });
  await expect(weights.getByRole("row", { name: /Not in git/ })).toContainText("−40");

  // The address keeps the tab.
  await expect(page).toHaveURL(/tab=health/);
});

test("measures the project and cleans up its build folders after a confirmation", async ({
  page,
}) => {
  await openHealthTab(page);
  await expect(panel(page, "Disk usage")).toContainText("Not measured yet");
  await expect(panel(page, "Cleanup")).toContainText("Measure the project first");
  await panel(page, "Disk usage").getByRole("button", { name: "Measure" }).click();
  await expect(panel(page, "Disk usage")).toContainText("2.2 GB");

  const cleanup = panel(page, "Cleanup");
  await cleanup.getByRole("checkbox", { name: "Clean up dist" }).uncheck();
  await cleanup.getByRole("button", { name: "Clean up 1 folder…" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText("node_modules");
  await expect(confirm).not.toContainText("dist");
  await confirm.getByRole("button", { name: /^Move to the/ }).click();
  await expect(page.getByText(/^Moved 1 build folder to the/)).toBeVisible();
});

test("checks packages and runs a build, each after a confirmation", async ({ page }) => {
  await openHealthTab(page);
  const deps = panel(page, "Dependencies");
  await deps.getByRole("button", { name: "Check packages…" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("This uses the network.");
  await page.getByRole("alertdialog").getByRole("button", { name: "Check", exact: true }).click();
  await expect(deps).toContainText("outdated package");

  const builds = panel(page, "Builds and tests");
  await builds.getByRole("button", { name: "Trust web-app" }).click();
  await builds.getByRole("button", { name: "Build web-app" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("npm run build");
  await page.getByRole("alertdialog").getByRole("button", { name: "Run" }).click();
  const output = page.getByRole("dialog", { name: "Build of web-app" });
  await expect(output.getByRole("status")).toContainText("Passed");
  await output.getByRole("button", { name: "Close" }).first().click();
  await expect(builds).toContainText("Passed");
});

test("says why a project that isn't in git can't run builds", async ({ page }) => {
  await openHealthTab(page, "api");
  await expect(panel(page, "Triage")).toContainText("Not in git");
  await expect(panel(page, "Builds and tests")).toContainText(
    "Only git repositories can be trusted.",
  );
  await expect(panel(page, "Dependencies")).toContainText(".NET 6: support ended");
});

test("the Triage view explains the buckets and the score", async ({ page }) => {
  await openHealthTab(page);
  await page.getByRole("link", { name: "Health" }).click();
  await page.getByText("What “at risk” and the score mean").click();
  await expect(page.getByText("It starts at 100 and each finding takes points off")).toBeVisible();
});
