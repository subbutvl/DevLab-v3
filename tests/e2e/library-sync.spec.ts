import { expect, test, type Page } from "@playwright/test";

// Mock backend (src/lib/ipc/mockGit.ts): the library has three changes, and no branch on
// the remote. Fake secrets are put together here, because no complete one may be in the
// repository.

const token = (end: string) => ["gh", "p_", "aB3dE5fG7hJ9kL2mN4pQ6rS8tV1wX3yZ5a", end].join("");

const set = (page: Page, switches: Record<string, string>) =>
  page.evaluate((values) => {
    for (const [key, value] of Object.entries(values)) {
      localStorage.setItem(`devlab.mock.${key}`, value);
    }
  }, switches);

async function openSync(page: Page, switches: Record<string, string> = {}) {
  await page.goto("/onboarding");
  await set(page, switches);
  await page.getByRole("button", { name: "Get started" }).click();
  await page.getByRole("button", { name: "Add folder" }).click();
  await page.getByRole("button", { name: "Scan 1 folder" }).click();
  await page.getByRole("button", { name: "Import 2 projects" }).click();
  await page.getByRole("link", { name: "Library" }).click();
  await view(page, "Sync").click();
  await page.getByRole("button", { name: "Open a library…" }).click();
  await expect(changes(page)).toBeVisible();
}

const view = (page: Page, name: string) => page.getByRole("radio", { name, exact: true });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const changes = (page: Page) => page.getByRole("grid", { name: "Changed files" });
const message = (page: Page) => page.getByRole("textbox", { name: "Commit message" });
const commit = (page: Page) => page.getByRole("button", { name: /^Commit \d/ });
const question = (page: Page) => page.getByRole("alertdialog");
const secrets = (page: Page) => question(page).getByRole("list", { name: "Possible secrets" });
const committed = (page: Page) => page.getByText(/^Committed abc/);

/** Space stages the row with this file. */
async function stage(page: Page, name: string) {
  await changes(page).getByRole("row").filter({ hasText: name }).first().focus();
  await page.keyboard.press("Space");
  await expect(commit(page)).toContainText("1 file");
}

async function setRemote(page: Page, url: string) {
  await page.getByRole("button", { name: "Set remote…" }).click();
  await page.getByLabel("Address (HTTPS or SSH)").fill(url);
  await page.getByRole("button", { name: "Continue…" }).click();
}

test("commits changes, sets a remote, and confirms the first push", async ({ page }) => {
  await openSync(page);
  await stage(page, "CLAUDE.md");
  await message(page).fill("Update the rules");
  await commit(page).click();
  await expect(committed(page)).toBeVisible();
  await expect(question(page)).toBeHidden();

  await setRemote(page, "https://example.com/me/library.git");
  await expect(page.getByText("https://example.com/me/library.git")).toBeVisible();
  await expect(page.getByRole("button", { name: "Change remote…" })).toBeEnabled();

  await button(page, "Push").click();
  await expect(question(page)).toContainText("for the first time");
  await question(page).getByRole("button", { name: "Push" }).click();
  await expect(page.getByText("Up to date with origin/main")).toBeVisible();
});

test("asks before a possible secret is committed, again if it changes", async ({ page }) => {
  await openSync(page, { libraryDiffLine: token("B7") });
  await stage(page, "CLAUDE.md");
  await message(page).fill("Update the rules");
  await commit(page).click();
  await expect(secrets(page)).toContainText("items/rules/web-rules/CLAUDE.md, line 2");
  await expect(secrets(page)).not.toContainText(token("B7").slice(0, 12));
  // Enter doesn't commit it, because Cancel has the focus.
  await expect(question(page).getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(question(page)).toBeHidden();
  await expect(message(page)).toHaveValue("Update the rules");
  await expect(committed(page)).toBeHidden();

  // Another program stages something else while the question is open.
  await commit(page).click();
  await expect(secrets(page)).toBeVisible();
  await set(page, { libraryDiffLine: `${token("C8")} and ${token("D9")}` });
  await question(page).getByRole("button", { name: "None is a secret, commit" }).click();
  await expect(question(page)).toContainText("Commit 2 possible secrets?");
  await expect(committed(page)).toBeHidden();
  await question(page).getByRole("button", { name: "None is a secret, commit" }).click();
  await expect(committed(page)).toBeVisible();
  await expect(message(page)).toHaveValue("");
});

test("checks the message, and says which files weren't checked", async ({ page }) => {
  await openSync(page);
  await stage(page, "cover.png");
  await message(page).fill(`Use ${token("B7")}`);
  await commit(page).click();
  await expect(secrets(page)).toContainText("Commit message");
  const unchecked = question(page).getByRole("list", { name: "Not fully checked" });
  await expect(unchecked).toContainText("cover.png");
  await page.keyboard.press("Escape");

  await message(page).fill("Add a cover");
  await commit(page).click();
  await expect(question(page)).toContainText("Commit without a full check?");
  await expect(secrets(page)).toBeHidden();
  await question(page).getByRole("button", { name: "Commit anyway" }).click();
  await expect(committed(page)).toBeVisible();
});

test("leaving the page while it asks commits nothing", async ({ page }) => {
  await openSync(page, { libraryDiffLine: token("B7") });
  await stage(page, "CLAUDE.md");
  await message(page).fill("Update the rules");
  await commit(page).click();
  await expect(secrets(page)).toBeVisible();
  await page.goBack();
  await expect(question(page)).toBeHidden();
  await view(page, "Sync").click();
  await expect(message(page)).toHaveValue("Update the rules");
  // It isn't stuck, and the file is still staged.
  await expect(commit(page)).toBeEnabled();
  await expect(commit(page)).toContainText("1 file");
  await expect(committed(page)).toBeHidden();
});

test("only sets the remote after trust and a confirmation", async ({ page }) => {
  await openSync(page, { noTrust: "1", libraryNoRemote: "1" });
  const address = page.getByLabel("Address (HTTPS or SSH)");
  await setRemote(page, "https://example.com/me/library.git");
  await expect(page.getByRole("button", { name: "Continue…" })).toBeEnabled();
  await expect(address).toHaveValue("https://example.com/me/library.git");

  // Trusted, but the question about the address is cancelled.
  await page.evaluate(() => {
    localStorage.removeItem("devlab.mock.noTrust");
  });
  await page.getByRole("button", { name: "Continue…" }).click();
  await expect(page.getByRole("button", { name: "Continue…" })).toBeEnabled();
  await expect(address).toHaveValue("https://example.com/me/library.git");

  await address.fill("https://me:password@example.com/library.git");
  await page.getByRole("button", { name: "Continue…" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("Leave out");
  await page.keyboard.press("Escape");
  await expect(page.getByText("No remote.", { exact: false })).toBeVisible();
});

test("says why the remote can't be changed", async ({ page }) => {
  await openSync(page, { libraryRemoteProblem: "Change the remote in a terminal" });
  const change = page.getByRole("button", { name: "Set remote…" });
  await expect(change).toBeDisabled();
  await expect(change).toHaveAttribute("title", "Change the remote in a terminal");
});

test("another library starts without the old one's message", async ({ page }) => {
  await openSync(page);
  await message(page).fill("For the old library");
  await view(page, "My library").click();
  await page.getByRole("button", { name: "Use another library" }).click();
  await question(page).getByRole("button", { name: "Stop using it" }).click();
  await view(page, "Sync").click();
  await page.getByRole("button", { name: "Open a library…" }).click();
  await expect(message(page)).toHaveValue("");
});

test("waits for a push before another library can be used", async ({ page }) => {
  await openSync(page, { gitSlow: "4000" });
  await button(page, "Push").click();
  await question(page).getByRole("button", { name: "Push" }).click();
  await expect(button(page, "Cancel")).toBeVisible();
  await view(page, "My library").click();
  await expect(page.getByRole("button", { name: "Use another library" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Use another library" })).toBeEnabled();
});
