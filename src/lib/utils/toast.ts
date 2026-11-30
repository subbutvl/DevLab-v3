import { toast } from "sonner";
import { formatErrorDetails } from "@/lib/ipc/errors";

/** An error toast that stays until dismissed and can copy its details (DESIGN-SYSTEM.md §4). */
export function toastError(title: string, error: unknown): void {
  const details = formatErrorDetails(error);
  toast.error(title, {
    description: error instanceof Error ? error.message : undefined,
    duration: Infinity,
    closeButton: true,
    action: {
      label: "Copy details",
      onClick: () => {
        navigator.clipboard.writeText(details).catch(() => {
          toast.error("Couldn't copy the details");
        });
      },
    },
  });
}
