import type { ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export interface ConfirmDialogProps {
  title: string;
  confirmLabel: string;
  onConfirm: () => void;
  /** Also called after confirming. */
  onClose: () => void;
  /** "default" if nothing can be lost. */
  variant?: "destructive" | "default";
  /** Exactly what happens, and what doesn't. */
  children: ReactNode;
}

/** Confirms an action, usually a destructive one (DESIGN-SYSTEM.md → Confirmations). Mount it to open it. */
export function ConfirmDialog(props: ConfirmDialogProps) {
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <AlertDialogContent className="sm:max-w-105">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-title">{props.title}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            {/* Scrolls if it's long, so the title and buttons always fit. The margin leaves
                space for focus rings. */}
            <div className="-m-1 flex max-h-[calc(100vh-11rem)] flex-col gap-2 overflow-y-auto p-1 text-small *:shrink-0">
              {props.children}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant={props.variant ?? "destructive"} onClick={props.onConfirm}>
            {props.confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
