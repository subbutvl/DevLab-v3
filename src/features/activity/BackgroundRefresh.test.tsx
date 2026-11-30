import { QueryClientProvider } from "@tanstack/react-query";
import { act, render } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "@/app/queryClient";
import { DEFAULT_ACTIVITY_SETTINGS } from "@/core/activity/status";
import { useRefreshStore } from "@/lib/stores/refresh";
import { useScanStore } from "@/lib/stores/scan";
import type { RefreshAllOptions } from "./api";
import { BackgroundRefresh } from "./BackgroundRefresh";
import { MIN_INTERVAL_MS, refreshClock } from "./refreshClock";

const mocks = vi.hoisted(() => ({
  refreshAll: vi.fn<(options: RefreshAllOptions) => Promise<string | null>>(),
  settings: vi.fn(),
  toastError: vi.fn(),
  focus: vi.fn<() => void>(),
}));

vi.mock("./api", () => ({
  refreshAll: mocks.refreshAll,
  fetchActivitySettings: mocks.settings,
}));
vi.mock("@/lib/utils/toast", () => ({ toastError: mocks.toastError }));
vi.mock("@/lib/ipc/window", () => ({
  onWindowFocus: (handler: () => void) => {
    mocks.focus.mockImplementation(handler);
    return Promise.resolve(() => undefined);
  },
}));

/** Lets pending promises finish without moving the clock. */
const settle = () => act(() => vi.advanceTimersByTimeAsync(0));

async function mount() {
  const view = render(
    <StrictMode>
      <QueryClientProvider client={createQueryClient()}>
        <BackgroundRefresh />
      </QueryClientProvider>
    </StrictMode>,
  );
  await settle();
  return view;
}

async function focusWindow() {
  mocks.focus();
  mocks.focus(); // the native and the webview event can both fire
  await settle();
}

/** Makes the next refresh wait until the returned function is called. */
function holdNextRefresh() {
  let release: () => void = () => undefined;
  mocks.refreshAll.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = () => {
          resolve(null);
        };
      }),
  );
  return () => {
    release();
  };
}

describe("BackgroundRefresh", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    refreshClock.lastStart = -Infinity;
    mocks.refreshAll.mockReset().mockResolvedValue(null);
    mocks.settings.mockReset().mockResolvedValue(DEFAULT_ACTIVITY_SETTINGS);
    mocks.toastError.mockReset();
    useScanStore.setState({ activity: null });
    useRefreshStore.setState({ progress: null });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("runs once on start, then on focus at most every 5 minutes", async () => {
    await mount();
    expect(mocks.refreshAll).toHaveBeenCalledTimes(1);

    vi.setSystemTime(Date.now() + MIN_INTERVAL_MS - 1);
    await focusWindow();
    expect(mocks.refreshAll).toHaveBeenCalledTimes(1);

    vi.setSystemTime(Date.now() + 1);
    await focusWindow();
    expect(mocks.refreshAll).toHaveBeenCalledTimes(2);
  });

  it("doesn't run again when the shell is reopened soon after", async () => {
    const view = await mount();
    view.unmount();
    await mount();
    expect(mocks.refreshAll).toHaveBeenCalledTimes(1);
  });

  it("stops when the shell closes, and starts over next time", async () => {
    const release = holdNextRefresh();
    const view = await mount();
    const options = mocks.refreshAll.mock.calls[0]?.[0];
    expect(options?.shouldStop()).toBe(false);
    view.unmount();
    expect(options?.shouldStop()).toBe(true);
    release();

    await mount();
    expect(mocks.refreshAll).toHaveBeenCalledTimes(2);
  });

  it("does nothing on its own when turned off, but still runs when asked", async () => {
    mocks.settings.mockResolvedValue({ ...DEFAULT_ACTIVITY_SETTINGS, backgroundRefresh: false });
    await mount();
    await focusWindow();
    expect(mocks.refreshAll).not.toHaveBeenCalled();

    useRefreshStore.getState().requestRefresh();
    await settle();
    expect(mocks.refreshAll).toHaveBeenCalledTimes(1);
  });

  it("waits while a scan is running", async () => {
    useScanStore.setState({
      activity: { scanId: "s", phase: "scanning", current: 1, total: 1 },
    });
    await mount();
    expect(mocks.refreshAll).not.toHaveBeenCalled();
  });

  it("runs once more, not at the same time, for requests during a refresh", async () => {
    const release = holdNextRefresh();
    await mount();
    useRefreshStore.getState().requestRefresh();
    useRefreshStore.getState().requestRefresh();
    await settle();
    expect(mocks.refreshAll).toHaveBeenCalledTimes(1);

    release();
    await settle();
    expect(mocks.refreshAll).toHaveBeenCalledTimes(2);
  });

  it("shows errors, clears its progress and can run again", async () => {
    mocks.refreshAll.mockImplementationOnce(({ onProgress }) => {
      onProgress(1, 2);
      return Promise.reject(new Error("database is locked"));
    });
    await mount();
    expect(mocks.toastError).toHaveBeenCalledOnce();
    expect(useRefreshStore.getState().progress).toBeNull();

    useRefreshStore.getState().requestRefresh();
    await settle();
    expect(mocks.refreshAll).toHaveBeenCalledTimes(2);
  });
});
