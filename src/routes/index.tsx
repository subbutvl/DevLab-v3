import { createFileRoute, redirect } from "@tanstack/react-router";
import { fetchScanRoots } from "@/features/scan-import";
import { queryKeys } from "@/lib/queryKeys";

// First run (no scan roots) goes to onboarding (SPEC-phase-1.md §2).
export const Route = createFileRoute("/")({
  beforeLoad: async ({ context }) => {
    const roots = await context.queryClient.query({
      queryKey: queryKeys.scanRoots.list,
      queryFn: fetchScanRoots,
    });
    throw redirect({ to: roots.length === 0 ? "/onboarding" : "/projects" });
  },
});
