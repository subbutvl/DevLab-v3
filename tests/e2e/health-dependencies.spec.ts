import { expect, test, type Page } from "@playwright/test";

// Dependencies (SPEC-phase-7.md §9). Mock backend: web-app is an npm project, api a .NET 6
// project. Checks answer with fixed output; nothing uses the network.

async function openDependencies(page: Page, setup: Record<string, string> = {}) {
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
  await page.getByRole("radio", { name: "Dependencies" }).check();
  await expect(table(page)).toBeVisible();
}

const table = (page: Page) => page.getByRole("table", { name: "Dependencies of each project" });
const row = (page: Page, name: string) =>
  table(page)
    .getByRole("row")
    .filter({ has: page.getByRole("link", { name, exact: true }) });
const dialog = (page: Page) => page.getByRole("alertdialog").or(page.getByRole("dialog"));

async function selectBoth(page: Page) {
  await page.getByRole("checkbox", { name: "Select web-app" }).check();
  await page.getByRole("checkbox", { name: "Select api" }).check();
}

test("shows runtimes, and checks packages only after a confirmation", async ({ page }) => {
  await openDependencies(page);
  await expect(row(page, "api")).toContainText(".NET 6: support ended");
  await expect(row(page, "web-app")).toContainText("Not checked");
  await expect(row(page, "api")).toContainText("Never");

  // Nothing is selected yet, so there's nothing to check.
  const check = page.getByRole("button", { name: /^Check( \d+)?…$/ });
  await expect(check).toHaveAttribute("aria-disabled", "true");
  await selectBoth(page);
  await expect(check).toHaveText("Check 2…");

  // Cancelling the confirmation checks nothing.
  await check.click();
  await expect(dialog(page)).toContainText("This uses the network.");
  await expect(dialog(page)).toContainText("npm's registry, usually registry.npmjs.org");
  await expect(dialog(page)).toContainText("NuGet, usually nuget.org");
  await expect(
    dialog(page).getByRole("list", { name: "Commands of npm" }).getByRole("listitem"),
  ).toHaveText(["npm outdated --json --long", "npm audit --json"]);
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  await expect(row(page, "web-app")).toContainText("Never");

  await check.click();
  await dialog(page).getByRole("button", { name: "Check", exact: true }).click();
  await expect(page.getByText("Finished 2 checks")).toBeVisible();
  await expect(row(page, "web-app")).toContainText("Worst: high");
  await expect(row(page, "web-app").getByRole("cell").nth(3)).toHaveText("2");
  await expect(row(page, "web-app").getByRole("cell").nth(4)).toHaveText("1");
  await expect(row(page, "api").getByRole("cell").nth(3)).toHaveText("1");

  await page.getByRole("button", { name: "Show the packages of web-app" }).click();
  const packages = page.getByRole("dialog", { name: "Packages of web-app" });
  await expect(packages.getByRole("table", { name: "Outdated packages" })).toContainText(
    "typescript",
  );
  await expect(packages.getByRole("row").filter({ hasText: "typescript" })).toContainText("Major");
  await expect(packages.getByRole("table", { name: "Vulnerable packages" })).toContainText(
    "Command Injection in lodash",
  );
  await page.keyboard.press("Escape");
  await expect(packages).toBeHidden();
});

test("shows the tool's message when a check fails", async ({ page }) => {
  await openDependencies(page, { "devlab.mock.depsFail": "/mock/projects/web-app" });
  await page.getByRole("checkbox", { name: "Select web-app" }).check();
  await page.getByRole("button", { name: "Check 1…" }).click();
  await dialog(page).getByRole("button", { name: "Check", exact: true }).click();
  await expect(page.getByText("Finished 1 check. 1 check failed.")).toBeVisible();
  await expect(row(page, "web-app")).toContainText("The check failed");
  await page.getByRole("button", { name: "Show the packages of web-app" }).click();
  await expect(page.getByRole("dialog", { name: "Packages of web-app" })).toContainText(
    "This command requires an existing lockfile.",
  );
});

test("can be cancelled, and the projects after it aren't checked", async ({ page }) => {
  await openDependencies(page, { "devlab.mock.depsSlow": "1500" });
  await selectBoth(page);
  await page.getByRole("button", { name: "Check 2…" }).click();
  await dialog(page).getByRole("button", { name: "Check", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Checking… 1 of 2" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("Finished 0 checks before it was cancelled")).toBeVisible();
  await expect(row(page, "web-app")).toContainText("Never");
  await expect(row(page, "api")).toContainText("Never");
});

test("filters and searches", async ({ page }) => {
  await openDependencies(page);
  await page.getByRole("combobox", { name: "Show" }).click();
  await page.getByRole("option", { name: "Runtime ended or ending" }).click();
  await expect(table(page).getByRole("link")).toHaveText(["api"]);
  await page.getByRole("combobox", { name: "Show" }).click();
  await page.getByRole("option", { name: "All projects" }).click();
  await page.getByRole("searchbox", { name: "Search projects" }).fill("web");
  await expect(table(page).getByRole("link")).toHaveText(["web-app"]);
});
