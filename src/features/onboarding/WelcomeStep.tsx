import { ShieldCheck } from "lucide-react";

/** Step 1 of onboarding (SPEC-phase-1.md §2). The folder step lands with M4. */
export function WelcomeStep() {
  return (
    <div className="flex h-full items-center justify-center p-6">
      <div className="flex w-full max-w-md flex-col gap-4">
        <img src="/devlab.svg" alt="" className="size-10" />
        <div className="flex flex-col gap-1.5">
          <h1 className="text-display">Welcome to DevLab</h1>
          <p className="text-body text-muted-foreground">
            DevLab finds the development projects on this machine and lets you browse, open and
            organize them in one place.
          </p>
        </div>
        <p className="flex items-start gap-2 rounded-md bg-muted p-3 text-small text-muted-foreground">
          <ShieldCheck className="mt-px size-4 shrink-0" aria-hidden />
          Everything stays on this machine. DevLab only reads folders you choose.
        </p>
      </div>
    </div>
  );
}
