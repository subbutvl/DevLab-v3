import { CircleCheck, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cancelScan } from "@/lib/ipc/scan";
import { useRefreshStore } from "@/lib/stores/refresh";
import { useScanStore, type ScanActivity } from "@/lib/stores/scan";
import { cn } from "@/lib/utils";
import { toastError } from "@/lib/utils/toast";

export interface ScanStatusProps {
  collapsed: boolean;
}

const VERBS = { scanning: "Scanning", detecting: "Reading", activity: "Checking" } as const;

function describe(
  activity: ScanActivity | null,
  refresh: { done: number; total: number } | null,
): string {
  if (activity) {
    return `${VERBS[activity.phase]} ${String(activity.current)} of ${String(activity.total)}`;
  }
  if (refresh) return `Refreshing ${String(refresh.done)} of ${String(refresh.total)}`;
  return "Scan idle";
}

/** Scan status at the bottom of the sidebar (SPEC-phase-1.md §1). */
export function ScanStatus({ collapsed }: ScanStatusProps) {
  const activity = useScanStore((state) => state.activity);
  const refresh = useRefreshStore((state) => state.progress);
  const label = describe(activity, refresh);
  const isBusy = activity !== null || refresh !== null;
  const Icon = isBusy ? Loader2 : CircleCheck;

  return (
    <div
      className={cn(
        "flex h-7 items-center gap-2 px-4 text-small text-muted-foreground",
        collapsed && "justify-center px-0",
      )}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <span role="status" className="flex min-w-0 flex-1 items-center justify-center gap-2">
            <Icon className={cn("size-3.5 shrink-0", isBusy && "animate-spin")} aria-hidden />
            <span className={collapsed ? "sr-only" : "flex-1 truncate tabular-nums"}>{label}</span>
          </span>
        </TooltipTrigger>
        <TooltipContent side="right">{label}</TooltipContent>
      </Tooltip>
      {activity?.phase === "scanning" && !collapsed ? (
        <Button
          variant="ghost"
          size="icon-xs"
          title="Cancel scan"
          aria-label="Cancel scan"
          onClick={() => {
            cancelScan(activity.scanId).catch((error: unknown) => {
              toastError("Couldn't cancel the scan", error);
            });
          }}
        >
          <X aria-hidden />
        </Button>
      ) : null}
    </div>
  );
}
