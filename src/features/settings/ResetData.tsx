import { useState } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getDb } from "@/db";
import { resetAllData } from "@/db/reset";
import { resetRustData } from "@/lib/ipc/data";
import { useRefreshStore } from "@/lib/stores/refresh";
import { useScanStore } from "@/lib/stores/scan";
import { toastError } from "@/lib/utils/toast";
import { SettingRow } from "@/components/common/SettingRow";

const CONFIRM_WORD = "reset";

/** Theme and sidebar state. They are kept outside the database. */
const BROWSER_KEYS = ["devlab.theme", "devlab.layout"];

/** "Reset all data" (SPEC-phase-1.md §10): first what happens, then typing a word. */
export function ResetData() {
  const isBusy = useScanStore((state) => state.activity !== null);
  const isRefreshing = useRefreshStore((state) => state.progress !== null);
  const [step, setStep] = useState<"closed" | "explain" | "confirm" | "resetting">("closed");
  const [word, setWord] = useState("");

  const reset = async () => {
    setStep("resetting");
    try {
      await resetAllData(await getDb(), resetRustData);
      for (const key of BROWSER_KEYS) localStorage.removeItem(key);
      // Start over, so nothing in memory can bring old data back.
      window.location.replace("/");
    } catch (error) {
      setStep("closed");
      toastError("Couldn't reset everything", error);
    }
  };

  return (
    <>
      <SettingRow
        label="Reset all data"
        description="Start over, as if DevLab had just been installed. Project folders aren't touched."
      >
        <Button
          variant="outline"
          disabled={isBusy || isRefreshing}
          title={isBusy || isRefreshing ? "Wait for the scan or refresh to finish" : undefined}
          onClick={() => {
            setWord("");
            setStep("explain");
          }}
        >
          Reset…
        </Button>
      </SettingRow>

      <AlertDialog
        open={step !== "closed"}
        onOpenChange={(open) => {
          if (!open && step !== "resetting") setStep("closed");
        }}
      >
        <AlertDialogContent className="sm:max-w-105">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-title">
              {step === "explain" ? "Reset all DevLab data?" : "This can't be undone"}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="flex flex-col gap-2 text-left text-small">
                {step === "explain" ? (
                  <>
                    <span>This permanently removes from DevLab:</span>
                    <ul className="list-disc pl-5">
                      <li>the project list, with each project's workspace and editor</li>
                      <li>all workspaces</li>
                      <li>your presets for new projects</li>
                      <li>all scan roots</li>
                      <li>custom programs</li>
                      <li>which repositories you trust</li>
                      <li>where your library is</li>
                      <li>all settings, including the global shortcut and the tray icon</li>
                    </ul>
                    <span>Your project folders, your library and their files are not touched.</span>
                  </>
                ) : (
                  <label htmlFor="reset-word">
                    Type <strong>{CONFIRM_WORD}</strong> to remove all DevLab data.
                  </label>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>

          {step === "explain" ? null : (
            <Input
              id="reset-word"
              value={word}
              autoComplete="off"
              autoFocus
              disabled={step === "resetting"}
              onChange={(event) => {
                setWord(event.target.value);
              }}
            />
          )}

          <AlertDialogFooter>
            <AlertDialogCancel disabled={step === "resetting"}>Cancel</AlertDialogCancel>
            {step === "explain" ? (
              <Button
                variant="destructive"
                onClick={() => {
                  setStep("confirm");
                }}
              >
                Continue
              </Button>
            ) : (
              <Button
                variant="destructive"
                disabled={word.trim().toLowerCase() !== CONFIRM_WORD || step === "resetting"}
                onClick={() => void reset()}
              >
                {step === "resetting" ? "Resetting…" : "Reset all data"}
              </Button>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
