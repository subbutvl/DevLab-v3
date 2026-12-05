import { expect, test, type Page } from "@playwright/test";

// Builds and tests (SPEC-phase-7.md §10, ADR-0015). Mock backend: web-app is an npm git
// repository with a build script, api a .NET project that isn't a git repository. Nothing
// runs; the mock streams fixed output.

async function openBuilds(page: Page, setup: Record<string, string> = {}) {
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
  await expect(async () => {
    await page.getByRole("link", { name: "Health" }).click();
    await expect(page.getByRole("heading", { name: "Health", level: 1 })).toBeVisible({
      timeout: 2_000,
    });
  }).toPass();
  await page.getByRole("radio", { name: "Builds" }).check();
  await expect(table(page)).toBeVisible();
}

const table = (page: Page) => page.getByRole("table", { name: "Builds and tests of each project" });
const row = (page: Page, name: string) =>
  table(page)
    .getByRole("row")
    .filter({ has: page.getByRole("link", { name, exact: true }) });

async function trustWebApp(page: Page) {
  await row(page, "web-app").getByRole("button", { name: "Trust web-app" }).click();
  await expect(row(page, "web-app").getByRole("button", { name: "Build web-app" })).toBeVisible();
}

test("runs a build only in a trusted project, after showing what runs", async ({ page }) => {
  await openBuilds(page);
  await expect(row(page, "api")).toContainText("Only git repositories can be trusted.");
  await expect(row(page, "web-app")).toContainText("Never run");
  await expect(row(page, "web-app")).toContainText("No test script");
  await expect(row(page, "web-app").getByRole("button", { name: "Build web-app" })).toHaveCount(0);

  await trustWebApp(page);
  await row(page, "web-app").getByRole("button", { name: "Build web-app" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText("npm run build");
  await expect(confirm).toContainText("Script build");
  await expect(confirm).toContainText("tsc -b && vite build");
  await expect(confirm).toContainText("This runs the project's own code.");

  // Cancelling runs nothing.
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(row(page, "web-app")).toContainText("Never run");

  await row(page, "web-app").getByRole("button", { name: "Build web-app" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Run" }).click();
  const output = page.getByRole("dialog", { name: "Build of web-app" });
  await expect(output.getByRole("status")).toContainText("Passed");
  await expect(output.getByRole("log", { name: "Output" })).toContainText("built in 1.20s");
  await output.getByRole("button", { name: "Close" }).first().click();
  await expect(row(page, "web-app")).toContainText("Passed");

  // The stored output, from the database.
  await row(page, "web-app")
    .getByRole("button", { name: "Show the output of the last build of web-app" })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Build of web-app" }).getByRole("log"),
  ).toContainText("vite v7 building for production...");
});

test("stores a failed build with its exit code", async ({ page }) => {
  await openBuilds(page, { "devlab.mock.runFails": "1" });
  await trustWebApp(page);
  await row(page, "web-app").getByRole("button", { name: "Build web-app" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Run" }).click();
  const output = page.getByRole("dialog", { name: "Build of web-app" });
  await expect(output.getByRole("status")).toContainText("Failed (exit code 2)");
  await expect(output.getByRole("log")).toContainText("error TS2322");
  await page.keyboard.press("Escape");
  await expect(row(page, "web-app")).toContainText("Failed (exit code 2)");
});

test("Stop ends a run, which can't be closed before that", async ({ page }) => {
  await openBuilds(page, { "devlab.mock.runSlow": "20000" });
  await trustWebApp(page);
  await row(page, "web-app").getByRole("button", { name: "Build web-app" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Run" }).click();
  const output = page.getByRole("dialog", { name: "Build of web-app" });
  await expect(output.getByRole("status")).toHaveText("Running…");
  await page.keyboard.press("Escape");
  await expect(output).toBeVisible();
  await output.getByRole("button", { name: "Stop" }).click();
  await expect(output.getByRole("status")).toContainText("Stopped");
  await output.getByRole("button", { name: "Close" }).first().click();
  await expect(row(page, "web-app")).toContainText("Stopped");
});

test("searches the projects", async ({ page }) => {
  await openBuilds(page);
  await page.getByRole("searchbox", { name: "Search projects" }).last().fill("api");
  await expect(row(page, "web-app")).toHaveCount(0);
  await expect(row(page, "api")).toBeVisible();
});
