import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { Project } from "@/core/types";
import { markProjectOpened } from "@/db/projects";
import { queryKeys } from "@/lib/queryKeys";
import { useMarkOpened } from "./queries";

vi.mock("@/db", () => ({ getDb: () => Promise.resolve({}) }));
vi.mock("@/db/projects", () => ({ markProjectOpened: vi.fn(() => Promise.resolve()) }));

type Row = Pick<Project, "id" | "lastOpenedAt">;

it("keeps when a project was opened if the list is being read again", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const queryKey = queryKeys.projects.list;
  client.setQueryData<Row[]>(queryKey, [{ id: "a", lastOpenedAt: null }]);

  // This read started before the project was opened, and ends after it.
  let finishOldRead: (rows: Row[]) => void = () => undefined;
  const oldRead = new Promise<Row[]>((resolve) => {
    finishOldRead = resolve;
  });
  const read = vi
    .fn<() => Promise<Row[]>>()
    .mockReturnValueOnce(oldRead)
    .mockImplementation(() => {
      const opened = vi.mocked(markProjectOpened).mock.calls[0];
      return Promise.resolve([{ id: "a", lastOpenedAt: opened?.[2] ?? null }]);
    });
  const { result } = renderHook(
    () => {
      // As in the tray, which always uses the list.
      useQuery({ queryKey, queryFn: read });
      return useMarkOpened();
    },
    {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
  await waitFor(() => {
    expect(read).toHaveBeenCalledTimes(1);
  });

  result.current("a");
  const openedAt = () => client.getQueryData<Row[]>(queryKey)?.[0]?.lastOpenedAt ?? null;
  await waitFor(() => {
    expect(openedAt()).not.toBeNull();
  });
  finishOldRead([{ id: "a", lastOpenedAt: null }]);
  await waitFor(() => {
    expect(client.isFetching()).toBe(0);
  });
  expect(openedAt()).not.toBeNull();
});
