import { expect, test, type Page } from "@playwright/test";

// Notes, and cards for choosing nothing. Mock backend (src/lib/ipc/mockScaffold.ts).

async function openForm(page: Page) {
  await page.goto("/onboarding");
  await page.getByRole("button", { name: "Get started" }).click();
  await page.getByRole("button", { name: "Add folder" }).click();
  await page.getByRole("button", { name: "Scan 1 folder" }).click();
  await page.getByRole("button", { name: "Import 2 projects" }).click();
  await page.getByRole("button", { name: "New project…" }).click();
  await expect(page.getByLabel("Name", { exact: true })).toBeFocused();
  await page.getByLabel("Name", { exact: true }).fill("my-app");
}

const card = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const chosen = (page: Page) =>
  page.getByRole("region", { name: "Your choices" }).getByRole("listitem");
const notes = (page: Page) => page.getByRole("list", { name: "Good to know" });
const question = (page: Page) => page.getByRole("alertdialog");
const view = (page: Page, name: string) =>
  page.getByRole("radio", { name, exact: true }).check({ force: true });

test("a known problem and its fix are shown before creating", async ({ page }) => {
  await openForm(page);
  await card(page, "Mock app").click();
  await expect(notes(page)).toHaveCount(0);

  await card(page, "Mock phone").click();
  const steps = ["Open <b>app.json</b>.", "Remove the last line."];
  const expectNote = async (place: ReturnType<typeof notes>) => {
    await expect(place).toHaveCount(1);
    await expect(place).toContainText("The mock check finds an error");
    await expect(place).toContainText("It comes from the mock template.");
    // Plain text, in order.
    await expect(place.getByRole("list").getByRole("listitem")).toHaveText(steps);
  };
  await expectNote(notes(page));
  await view(page, "Preview");
  await expectNote(notes(page));

  // A note doesn't block anything.
  await card(page, "Continue…").click();
  await expectNote(question(page).getByRole("list", { name: "Good to know" }));
});

test("a note can be for several choices, and only for information", async ({ page }) => {
  await openForm(page);
  await card(page, "Mock web").click();
  await expect(notes(page)).toHaveCount(0);
  await card(page, "Mock CSS").click();
  await expect(notes(page)).toContainText("Mock CSS needs the internet");
  await expect(notes(page)).not.toContainText("How to fix it");
  await card(page, "Remove Mock CSS").click();
  await expect(notes(page)).toHaveCount(0);
  await card(page, "Continue…").click();
  await expect(question(page)).toContainText("Create my-app?");
  await expect(question(page).getByRole("list", { name: "Good to know" })).toHaveCount(0);
});

test("choosing nothing is a card that removes only its category's choices", async ({ page }) => {
  await openForm(page);
  const [noStyle, noTools] = [card(page, "No style"), card(page, "No tools")];
  await expect(noStyle).toHaveAttribute("aria-pressed", "true");
  await expect(noStyle).toHaveAccessibleDescription("Only the template's own style");
  await expect(noTools).toHaveAttribute("aria-pressed", "true");
  // Nothing is chosen, so it isn't in the summary, and clicking it changes nothing.
  await noStyle.click();
  await expect(noStyle).toHaveAttribute("aria-pressed", "true");
  await expect(chosen(page)).toHaveCount(0);

  for (const name of ["Mock web", "Mock check", "Mock format"]) await card(page, name).click();
  await expect(noStyle).toHaveAttribute("aria-pressed", "true");
  await expect(noTools).toHaveAttribute("aria-pressed", "false");
  await card(page, "Mock CSS").click();
  await expect(noStyle).toHaveAttribute("aria-pressed", "false");

  await noTools.focus();
  await page.keyboard.press("Enter");
  await expect(chosen(page)).toHaveText(["Mock web", "Mock CSS"]);
  await expect(noTools).toHaveAttribute("aria-pressed", "true");
  await noStyle.click();
  await expect(chosen(page)).toHaveText(["Mock web"]);

  // A category without real choices isn't shown, and neither is its card.
  await expect(page.getByRole("heading", { name: "Empty" })).toHaveCount(0);
  await expect(card(page, "No empty")).toHaveCount(0);
});

test("the request is the same with or without clicking a card for nothing", async ({ page }) => {
  await openForm(page);
  // Otherwise, the first commit comes before the project's page.
  await page.getByRole("checkbox", { name: "Create a Git repository" }).click();
  await card(page, "Styled web").click();
  await card(page, "No style").click();
  await card(page, "Continue…").click();
  const command = question(page).getByRole("list", { name: "Commands" });
  await expect(command).toContainText("create-mock.js my-app");
  await question(page).getByRole("button", { name: "Create…" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "my-app" })).toBeVisible();
  const style = () => sessionStorage.getItem("devlab.mock.scaffoldStyle");
  expect(await page.evaluate(style)).toBe("none");
});
