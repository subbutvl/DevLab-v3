import { createMemoryHistory } from "@tanstack/react-router";
import { act, render, type RenderResult } from "@testing-library/react";
import { AppProviders } from "@/app/AppProviders";
import { createQueryClient } from "@/app/queryClient";
import { createAppRouter } from "@/app/router";

/** Renders the whole app at `path` with an in-memory history. */
export async function renderApp(path: string) {
  const queryClient = createQueryClient();
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [path] }));
  let result: RenderResult | undefined;
  await act(async () => {
    result = render(<AppProviders queryClient={queryClient} router={router} />);
    await router.load();
  });
  if (!result) throw new Error("render failed");
  return { ...result, router };
}
