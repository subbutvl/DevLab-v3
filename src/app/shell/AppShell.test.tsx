import { clearMocks } from "@tauri-apps/api/mocks";
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addRoot } from "@/lib/ipc/roots";
import { installMockIpc } from "@/lib/ipc/mock";
import { renderApp } from "@/test/renderApp";

describe("app shell", () => {
  beforeEach(() => {
    installMockIpc(); // starts with no scan roots, like a fresh install
  });
  afterEach(() => {
    // Unmount before removing the IPC mock: unmount unregisters event listeners.
    cleanup();
    clearMocks();
  });

  it("sends a first run (no scan roots) from / to onboarding", async () => {
    const { router } = await renderApp("/");
    expect(router.state.location.pathname).toBe("/onboarding");
    expect(await screen.findByRole("heading", { name: "Welcome to DevLab" })).toBeInTheDocument();
  });

  it("redirects / to the projects page inside the sidebar shell once a root exists", async () => {
    await addRoot();
    const { router } = await renderApp("/");

    expect(router.state.location.pathname).toBe("/projects");
    expect(screen.getByRole("heading", { level: 1, name: "All projects" })).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(within(nav).getByRole("link", { name: "Projects" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("navigates to the library", async () => {
    const user = userEvent.setup();
    const { router } = await renderApp("/projects");

    await user.click(screen.getByRole("link", { name: "Library" }));

    expect(router.state.location.pathname).toBe("/library");
    // The page loads its code first. That took 1.5 s on a busy computer.
    expect(
      await screen.findByRole("heading", { level: 1, name: "Library" }, { timeout: 4_000 }),
    ).toBeInTheDocument();
  });

  it("navigates to settings and shows the app version", async () => {
    const user = userEvent.setup();
    const { router } = await renderApp("/projects");

    await user.click(screen.getByRole("link", { name: "Settings" }));

    expect(router.state.location.pathname).toBe("/settings/general");
    // Its code loads first too. On a busy macOS computer in CI, 1 s wasn't enough.
    await user.click(await screen.findByRole("link", { name: "About" }, { timeout: 4_000 }));
    expect(await screen.findByText("0.1.0-mock")).toBeInTheDocument();
  });

  it("redirects an unknown settings section to general", async () => {
    const { router } = await renderApp("/settings/nope");
    expect(router.state.location.pathname).toBe("/settings/general");
  });

  it("switches the theme from settings and applies it to the document", async () => {
    const user = userEvent.setup();
    await renderApp("/settings/general");

    await user.click(screen.getByRole("radio", { name: /dark/i }));

    expect(document.documentElement).toHaveClass("dark");
    await user.click(screen.getByRole("radio", { name: /light/i }));
    expect(document.documentElement).not.toHaveClass("dark");
  });

  it("collapses the sidebar to icons", async () => {
    const user = userEvent.setup();
    await renderApp("/projects");

    await user.click(screen.getByRole("button", { name: "Collapse sidebar" }));

    expect(screen.getByRole("button", { name: "Expand sidebar" })).toBeInTheDocument();
    expect(screen.queryByText("Workspaces")).not.toBeInTheDocument();
  });
});
