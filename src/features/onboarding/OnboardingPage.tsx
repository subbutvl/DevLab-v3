import { useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Info, ShieldCheck } from "lucide-react";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  FolderList,
  ScanImportFlow,
  useAddScanRoot,
  useRemoveScanRoot,
  useScanRoots,
} from "@/features/scan-import";
import { pluralize } from "@/lib/utils/format";

type Step = "welcome" | "folders" | "scan";

const STEP_NUMBER: Record<Step, number> = { welcome: 1, folders: 2, scan: 3 };

const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.userAgent);

/** First run (SPEC-phase-1.md §2): welcome → add folders → scan → review → done. */
export function OnboardingPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>("welcome");
  const roots = useScanRoots();
  const addRoot = useAddScanRoot();
  const removeRoot = useRemoveScanRoot();

  const backToFolders = useCallback(() => {
    setStep("folders");
  }, []);
  const finish = useCallback(() => {
    void navigate({ to: "/projects" });
  }, [navigate]);

  const rootList = roots.data ?? [];

  return (
    <div className="flex h-full justify-center overflow-auto p-6">
      <div className="flex w-full max-w-3xl flex-col gap-5 py-8">
        <div className="flex items-center gap-3">
          <img src="/devlab.svg" alt="" className="size-8" />
          <span className="text-caption tracking-[0.05em] text-muted-foreground uppercase">
            Step {STEP_NUMBER[step]} of 3
          </span>
        </div>

        {step === "welcome" ? (
          <section className="flex max-w-md flex-col gap-4" aria-labelledby="onboarding-title">
            <div className="flex flex-col gap-1.5">
              <h1 id="onboarding-title" className="text-display">
                Welcome to DevLab
              </h1>
              <p className="text-body text-muted-foreground">
                DevLab finds the development projects on this machine and lets you browse, open and
                organize them in one place.
              </p>
            </div>
            <p className="flex items-start gap-2 rounded-md bg-muted p-3 text-small text-muted-foreground">
              <ShieldCheck className="mt-px size-4 shrink-0" aria-hidden />
              Everything stays on this machine. DevLab only reads folders you choose.
            </p>
            <div>
              <Button
                size="md"
                onClick={() => {
                  setStep("folders");
                }}
              >
                Get started
              </Button>
            </div>
          </section>
        ) : null}

        {step === "folders" ? (
          <section className="flex flex-col gap-4" aria-labelledby="onboarding-folders">
            <div className="flex flex-col gap-1.5">
              <h1 id="onboarding-folders" className="text-display">
                Choose folders to scan
              </h1>
              <p className="text-body text-muted-foreground">
                Pick the folders that hold your projects, such as a "Projects" or "code" folder.
                DevLab looks up to four levels deep.
              </p>
            </div>
            {isMac ? (
              <p className="flex items-start gap-2 text-small text-muted-foreground">
                <Info className="mt-px size-4 shrink-0" aria-hidden />
                macOS may ask for permission to access folders such as Documents or Desktop. Allow
                it so DevLab can read them.
              </p>
            ) : null}
            {roots.isError ? (
              <p role="alert" className="text-small text-destructive">
                Couldn't load folders: {roots.error.message}
              </p>
            ) : (
              <FolderList
                roots={rootList}
                adding={addRoot.isPending}
                onAdd={() => {
                  addRoot.mutate(undefined, {
                    onError: (error) => toast.error(`Couldn't add the folder: ${error.message}`),
                  });
                }}
                onRemove={(root) => {
                  removeRoot.mutate(
                    { id: root.id, removeProjects: false },
                    {
                      onError: (error) =>
                        toast.error(`Couldn't remove the folder: ${error.message}`),
                    },
                  );
                }}
              />
            )}
            <div className="flex gap-1.5">
              <Button
                variant="ghost"
                size="md"
                onClick={() => {
                  setStep("welcome");
                }}
              >
                <ArrowLeft aria-hidden />
                Back
              </Button>
              <Button
                size="md"
                disabled={rootList.length === 0}
                onClick={() => {
                  setStep("scan");
                }}
              >
                {rootList.length > 0 ? `Scan ${pluralize(rootList.length, "folder")}` : "Scan"}
              </Button>
            </div>
          </section>
        ) : null}

        {step === "scan" ? (
          <section className="flex min-h-0 flex-col gap-4" aria-labelledby="onboarding-scan">
            <h1 id="onboarding-scan" className="text-display">
              Find your projects
            </h1>
            <ScanImportFlow roots={rootList} onDone={finish} onCancel={backToFolders} />
          </section>
        ) : null}
      </div>
    </div>
  );
}
