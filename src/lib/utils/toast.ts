import { toast } from "sonner";
import { formatErrorDetails } from "@/lib/ipc/errors";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

/**
 * An error toast that stays until dismissed and can copy its details (DESIGN-SYSTEM.md §4).
 * `action` adds a button that helps fix the problem.
 */
export function toastError(title: string, error: unknown, action?: ToastAction): void {
  const details = formatErrorDetails(error);
  const copy: ToastAction = {
    label: "Copy details",
    onClick: () => {
      navigator.clipboard.writeText(details).catch(() => {
        toast.error("Couldn't copy the details");
      });
    },
  };
  toast.error(title, {
    description: error instanceof Error ? error.message : undefined,
    duration: Infinity,
    closeButton: true,
    ...(action ? { action, cancel: copy } : { action: copy }),
  });
}
