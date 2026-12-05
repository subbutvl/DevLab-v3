import { expect, test, type Page } from "@playwright/test";

// The stack builder. Mock backend (src/lib/ipc/mockScaffold.ts): the styles need "Mock web".
// "Mock paint" follows the rules, but wasn't tested, and "Old preset" isn't valid.

async function openForm(page: Page) {
  await page.goto("/onboarding");
  await page.getByRole("button", { name: "Get started" }).click();
  await page.getByRole("button", { name: "Add folder" }).click();
  await page.getByRole("button", { name: "Scan 1 folder" }).click();
  await page.getByRole("button", { name: "Import 2 projects" }).click();
  await page.getByRole("button", { name: "New project…" }).click();
  await expect(page.getByLabel("Name", { exact: true })).toBeFocused();
}

const card = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const summary = (page: Page) => page.getByRole("region", { name: "Your choices" });
const chosen = (page: Page) => summary(page).getByRole("listitem");
const next = (page: Page) => card(page, "Continue…");
const question = (page: Page) => page.getByRole("alertdialog");
const view = (page: Page, name: string) =>
  page.getByRole("radio", { name, exact: true }).check({ force: true });

test("starts empty, and shows what is chosen", async ({ page }) => {
  await openForm(page);
  await expect(summary(page)).toContainText("Choose something for Project.");
  await expect(chosen(page)).toHaveCount(0);
  await expect(next(page)).toHaveAttribute("aria-disabled", "true");
  // It has to look like it too.
  await expect(next(page)).toHaveCSS("opacity", "0.5");

  const api = card(page, "Mock API");
  await expect(api).toHaveAttribute("aria-pressed", "false");
  await expect(api).toHaveAccessibleDescription("An API for tests");
  await api.click();
  await expect(api).toHaveAttribute("aria-pressed", "true");
  await expect(chosen(page)).toHaveText(["Mock API"]);

  // Only one project at a time, so another one replaces it.
  await card(page, "Mock app").click();
  await expect(api).toHaveAttribute("aria-pressed", "false");
  await expect(chosen(page)).toHaveText(["Mock app"]);
  await card(page, "Mock app").click();
  await expect(chosen(page)).toHaveCount(0);
});

test("the whole card can be clicked, but only its name is the button", async ({ page }) => {
  await openForm(page);
  // Someone who uses their voice says the text that they see, so it has to be the name.
  await expect(card(page, "Mock app")).toHaveText("Mock app");
  await page.getByText("An app for tests", { exact: true }).click({ force: true });
  await expect(chosen(page)).toHaveText(["Mock app"]);
  // The corner with the check mark too.
  const cardBox = await card(page, "Mock app").locator("xpath=../..").boundingBox();
  if (!cardBox) throw new Error("The card isn't visible.");
  await page.mouse.click(cardBox.x + cardBox.width - 4, cardBox.y + cardBox.height - 4);
  await expect(chosen(page)).toHaveCount(0);
  // A click next to it does nothing.
  await page.mouse.click(cardBox.x + cardBox.width + 3, cardBox.y + cardBox.height / 2);
  await expect(chosen(page)).toHaveCount(0);
});

test("a blocked choice says why, and can't be chosen", async ({ page }) => {
  await openForm(page);
  const css = card(page, "Mock CSS");
  await card(page, "Mock API").click();
  await expect(css).toHaveAttribute("aria-disabled", "true");
  await expect(css).toHaveAccessibleDescription("Styles for tests Mock CSS needs Mock web.");
  await expect(page.getByText("Mock CSS needs Mock web.", { exact: true }).first()).toBeVisible();
  // It can have the focus, so its reason can be read. Neither the mouse nor the keyboard
  // chooses it.
  await css.focus();
  await expect(css).toBeFocused();
  for (const key of ["Enter", "Space"]) await page.keyboard.press(key);
  await css.click({ force: true });
  await expect(chosen(page)).toHaveText(["Mock API"]);

  await card(page, "Mock web").click();
  await expect(css).toHaveAttribute("aria-disabled", "false");
  await css.focus();
  await page.keyboard.press("Enter");
  await expect(chosen(page)).toHaveText(["Mock web", "Mock CSS"]);
  await page.keyboard.press("Space");
  await expect(chosen(page)).toHaveText(["Mock web"]);
});

test("never removes a choice that doesn't work any more", async ({ page }) => {
  await openForm(page);
  await page.getByLabel("Name", { exact: true }).fill("my-app");
  await card(page, "Mock web").click();
  await card(page, "Mock CSS").click();
  await expect(next(page)).toHaveAttribute("aria-disabled", "false");
  await expect(next(page)).toHaveCSS("opacity", "1");

  await card(page, "Mock API").click();
  await expect(chosen(page)).toHaveCount(2);
  await expect(chosen(page).nth(1)).toContainText("Mock CSS needs Mock web.");
  await expect(summary(page).getByRole("status")).toHaveText("Mock CSS needs Mock web.");
  await expect(next(page)).toHaveAttribute("aria-disabled", "true");
  await page.getByLabel("Name", { exact: true }).press("Enter");
  await expect(question(page)).toBeHidden();

  await card(page, "Remove Mock CSS").click();
  await expect(chosen(page)).toHaveText(["Mock API"]);
  await expect(next(page)).toHaveAttribute("aria-disabled", "false");
});

test("says if a combination wasn't tested", async ({ page }) => {
  await openForm(page);
  await page.getByLabel("Name", { exact: true }).fill("my-app");
  await card(page, "Mock web").click();
  await card(page, "Mock paint").click();
  await expect(summary(page)).toContainText(
    "This combination wasn't tested, so DevLab can't create it.",
  );
  await expect(next(page)).toHaveAttribute("aria-disabled", "true");
  await page.getByLabel("Name", { exact: true }).press("Enter");
  await expect(question(page)).toBeHidden();
});

test("a preset replaces the choices, and one that isn't valid says why", async ({ page }) => {
  await openForm(page);
  await card(page, "Mock API").click();
  await card(page, "Styled web").click();
  await expect(chosen(page)).toHaveText(["Mock web", "Mock CSS"]);
  await expect(card(page, "Styled web")).toHaveAttribute("aria-pressed", "true");
  // It's only a start.
  await card(page, "Mock CSS").click();
  await expect(card(page, "Styled web")).toHaveAttribute("aria-pressed", "false");

  const old = card(page, "Old preset");
  await expect(old).toHaveAttribute("aria-disabled", "true");
  await expect(old).toHaveAccessibleDescription("Mock CSS needs Mock web.");
  await old.click({ force: true });
  await expect(chosen(page)).toHaveText(["Mock web"]);
});

test("previews the commands and files, and creates nothing", async ({ page }) => {
  await openForm(page);
  await view(page, "Preview");
  await expect(page.getByText("Nothing to preview yet")).toBeVisible();

  await view(page, "Choose");
  await card(page, "Styled web").click();
  await page.getByLabel("License", { exact: true }).click();
  await page.getByRole("option", { name: "Apache 2.0" }).click();
  await view(page, "Preview");
  await expect(page.getByText("mock-tool new my-app mock-web mock-css")).toBeVisible();
  // The name isn't used before it's valid.
  const name = page.getByLabel("Name", { exact: true });
  await name.fill("Not valid");
  await expect(page.getByText("mock-tool new my-app mock-web mock-css")).toBeVisible();
  await name.fill("shop");
  await expect(page.getByText("mock-tool new shop mock-web mock-css")).toBeVisible();

  const files = page.getByRole("list", { name: "Files of shop" }).getByRole("listitem");
  await expect(files).toHaveCount(7);
  await expect(files.filter({ hasText: "src/mock.css" })).toContainText("changed by DevLab");
  await expect(files.filter({ hasText: "mock.config" })).toContainText("changed by DevLab");
  await expect(files.filter({ hasText: "LICENSE" })).toContainText("added by DevLab");
  await expect(files.filter({ hasText: "package.json" })).not.toContainText("DevLab");

  // Their files depend on the tool, so only DevLab's own are listed. The summary stays.
  await card(page, "Remove Mock CSS").click();
  await card(page, "Remove Mock web").click();
  await expect(page.getByText("Nothing to preview yet")).toBeVisible();
  await view(page, "Choose");
  await card(page, "Mock API").click();
  await view(page, "Preview");
  await expect(page.getByText("depend on the version of its tool")).toBeVisible();
  await expect(files).toHaveCount(4);
  expect(
    await page.evaluate(() => sessionStorage.getItem("devlab.mock.scaffoldCreated")),
  ).toBeNull();
});

test("the choices are kept when the form is opened again after a problem", async ({ page }) => {
  await openForm(page);
  await page.evaluate(() => {
    localStorage.setItem("devlab.mock.scaffold", "empty");
  });
  await page.getByLabel("Name", { exact: true }).fill("my-app");
  await card(page, "Styled web").click();
  await next(page).click();
  await expect(question(page)).toContainText("Mock web, Mock CSS, in this new folder:");
  await question(page).getByRole("button", { name: "Create…" }).click();
  await page.getByRole("button", { name: "Back to the form" }).click();
  await expect(chosen(page)).toHaveText(["Mock web", "Mock CSS"]);
});

test("the summary and Continue stay visible in the smallest window", async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 600 });
  await openForm(page);
  await card(page, "Mock API").click();
  await page.getByRole("checkbox", { name: "Create a Git repository" }).scrollIntoViewIfNeeded();
  await expect(next(page)).toBeInViewport({ ratio: 1 });
  await expect(chosen(page).first()).toBeInViewport({ ratio: 1 });
  expect(
    await page.evaluate("document.documentElement.scrollHeight - window.innerHeight"),
  ).toBeLessThanOrEqual(0);
  expect(
    await page.evaluate("document.documentElement.scrollWidth - window.innerWidth"),
  ).toBeLessThanOrEqual(0);
});

test("a template is only downloaded and copied, and says so", async ({ page }) => {
  await openForm(page);
  const name = page.getByLabel("Name", { exact: true });
  await name.fill("mock-forbidden");
  await card(page, "Mock phone").click();
  await expect(card(page, "Mock CSS")).toHaveAttribute("aria-disabled", "true");
  await view(page, "Preview");
  await expect(page.getByText("This downloads mock-template@7.8.9")).toContainText(
    "Then DevLab copies its files. No code from it runs.",
  );
  const files = page.getByRole("list", { name: "Files of mock-forbidden" });
  await expect(files.getByRole("listitem").filter({ hasText: "app.json" })).toContainText(
    "changed by DevLab",
  );

  // Rust can refuse more names than the form.
  await next(page).click();
  await expect(page.getByRole("alert")).toContainText("A mock project can't have this name.");
  await expect(question(page)).toBeHidden();

  await name.fill("my-app");
  await next(page).click();
  await expect(question(page)).toContainText("This downloads mock-template 7.8.9 (1 package)");
  await expect(question(page)).toContainText("No code from it runs");
  await expect(question(page)).not.toContainText("The tool works");
  await expect(question(page)).toContainText("except the ones that the template has");
  const commands = question(page).getByRole("list", { name: "Commands" }).getByRole("listitem");
  await expect(commands).toHaveCount(1);
  const changes = question(page).getByRole("list", { name: "Changed files" });
  await expect(changes.getByRole("listitem")).toHaveText(["app.json", "package.json"]);
  await expect(question(page)).toContainText("for the project's name:");
});

test("what a tool does is still described as before", async ({ page }) => {
  await openForm(page);
  await page.getByLabel("Name", { exact: true }).fill("my-app");
  await card(page, "Styled web").click();
  await view(page, "Preview");
  await expect(page.getByText("No code from it runs")).toHaveCount(0);
  await next(page).click();
  await expect(question(page)).toContainText("The first one downloads create-mock 4.5.6");
  await expect(question(page)).toContainText("The tool works in a private folder.");
  await expect(question(page)).not.toContainText("No code from it runs");
  await expect(question(page)).toContainText("for your choices:");
});

test("several tools can be chosen, and their files are shown before creating", async ({ page }) => {
  await openForm(page);
  await page.getByLabel("Name", { exact: true }).fill("my-app");
  const all = card(page, "Mock all");
  await card(page, "Mock API").click();
  await expect(all).toHaveAccessibleDescription(/Mock all needs Mock web\.$/);

  await card(page, "Mock web").click();
  await card(page, "Mock check").click();
  await card(page, "Mock format").click();
  await expect(chosen(page)).toHaveText(["Mock web", "Mock check", "Mock format"]);
  // A conflict works in both directions, and nothing is replaced.
  await expect(all).toHaveAttribute("aria-disabled", "true");
  await expect(all).toHaveAccessibleDescription(/Mock all already formats the code\.$/);
  await all.click({ force: true });
  await expect(chosen(page)).toHaveCount(3);
  await expect(next(page)).toHaveAttribute("aria-disabled", "false");

  await view(page, "Preview");
  const files = page.getByRole("list", { name: "Files of my-app" }).getByRole("listitem");
  await expect(files.filter({ hasText: "check.config" })).toContainText("added by DevLab");
  await expect(files.filter({ hasText: ".mockformat" })).toContainText("added by DevLab");
  await expect(files.filter({ hasText: "package.json" })).toContainText("changed by DevLab");
  await expect(files.filter({ hasText: "app.ts" })).not.toContainText("DevLab");

  await next(page).click();
  const created = question(page).getByRole("list", { name: "Created files" });
  await expect(created.getByRole("listitem")).toHaveText([".mockformat", "check.config"]);
  const changes = question(page).getByRole("list", { name: "Changed files" });
  await expect(changes.getByRole("listitem")).toHaveText(["package.json"]);
  await question(page).getByRole("button", { name: "Cancel" }).click();

  // Another project keeps the tools, and says why they don't fit.
  await view(page, "Choose");
  await card(page, "Mock API").click();
  await expect(chosen(page)).toHaveCount(3);
  await expect(summary(page)).toContainText("Mock check needs Mock web.");
  await expect(summary(page)).toContainText("Mock format needs Mock web.");
  await expect(next(page)).toHaveAttribute("aria-disabled", "true");
});

test("without code tools, no created files are listed", async ({ page }) => {
  await openForm(page);
  await page.getByLabel("Name", { exact: true }).fill("my-app");
  await card(page, "Mock web").click();
  await next(page).click();
  await expect(question(page)).toContainText("create-mock 4.5.6");
  await expect(question(page).getByRole("list", { name: "Created files" })).toHaveCount(0);
});

test("shows an icon for each choice that has one", async ({ page }) => {
  await openForm(page);
  await card(page, "Mock web").click();
  // The card is the element around its name's button, with the icon before it.
  const icon = (name: string) =>
    card(page, name).locator("xpath=ancestor::div[contains(@class, 'relative')][1]//img").first();
  await expect(icon("Mock CSS")).toHaveAttribute("src", "/stack-icons/tailwind-light.svg");
  await expect(icon("No style")).toHaveAttribute("src", "/stack-icons/css3-light.svg");
  await expect(icon("Mock check")).toHaveAttribute("src", "/stack-icons/eslint-light.svg");
});
