import { CircleCheck, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cancelScan } from "@/lib/ipc/scan";
import { useScanStore, type ScanActivity } from "@/lib/stores/scan";
import { cn } from "@/lib/utils";
import { toastError } from "@/lib/utils/toast";

export interface ScanStatusProps {
  collapsed: boolean;
}

function describe(activity: ScanActivity | null): string {
  if (!activity) return "Scan idle";
  const position = `${String(activity.current)} of ${String(activity.total)}`;
  return activity.phase === "scanning" ? `Scanning ${position}` : `Reading ${position}`;
}

/** Scan status at the bottom of the sidebar (SPEC-phase-1.md §1). */
export function ScanStatus({ collapsed }: ScanStatusProps) {
  const activity = useScanStore((state) => state.activity);
  const label = describe(activity);
  const Icon = activity ? Loader2 : CircleCheck;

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
            <Icon className={cn("size-3.5 shrink-0", activity && "animate-spin")} aria-hidden />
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
