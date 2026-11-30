import { useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { formatShortcut, readShortcut } from "@/core/shortcut";
import { isMac } from "@/lib/utils/platform";
import { useSetShortcut } from "./queries";

export interface ShortcutFieldProps {
  id: string;
  shortcut: string | null;
  /** Why the saved shortcut doesn't work now, or null. */
  savedProblem: string | null;
}

/** Records a shortcut. Escape, Tab or leaving the button cancels. */
export function ShortcutField({ id, shortcut, savedProblem }: ShortcutFieldProps) {
  const save = useSetShortcut();
  const [recording, setRecording] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const shown = recording ? problem : (save.error?.message ?? savedProblem);

  const onKeyDown = (event: KeyboardEvent) => {
    if (!recording) return;
    const { ctrlKey, altKey, shiftKey, metaKey, nativeEvent } = event;
    const alone = !ctrlKey && !altKey && !metaKey;
    if (alone && event.key === "Tab") return; // moves the focus, which cancels
    // Nothing else may react, such as Ctrl+K or the button itself.
    event.preventDefault();
    event.stopPropagation();
    nativeEvent.stopImmediatePropagation();
    if (alone && event.key === "Escape") {
      setRecording(false);
      return;
    }
    if (event.repeat) return;
    const result = readShortcut({ code: nativeEvent.code, ctrlKey, altKey, shiftKey, metaKey });
    if (result.kind === "problem") setProblem(result.message);
    if (result.kind === "shortcut") {
      setRecording(false);
      save.mutate(result.shortcut);
    }
  };

  let label = "Set a shortcut";
  if (recording) label = "Press the keys…";
  else if (shortcut !== null) label = formatShortcut(shortcut, isMac);

  return (
    <div className="flex max-w-72 flex-col items-end gap-1">
      <div className="flex gap-1.5">
        {shortcut !== null && !recording ? (
          <Button
            variant="ghost"
            size="sm"
            disabled={save.isPending}
            onClick={() => {
              save.mutate(null);
            }}
          >
            Turn off
          </Button>
        ) : null}
        <Button
          id={id}
          variant="outline"
          size="sm"
          className="min-w-32"
          aria-label={
            recording || shortcut === null ? label : `Global shortcut: ${label}. Change it`
          }
          aria-describedby={`${id}-status`}
          disabled={save.isPending}
          onKeyDown={onKeyDown}
          // Space ends a click when it's released, also after it was recorded.
          onKeyUp={(event) => {
            if (recording) event.preventDefault();
          }}
          onClick={(event) => {
            // On macOS, WebKit doesn't focus a button when it's clicked.
            event.currentTarget.focus();
            save.reset();
            setProblem(null);
            setRecording(true);
          }}
          onBlur={() => {
            setRecording(false);
          }}
        >
          {label}
        </Button>
      </div>
      <p id={`${id}-status`} role="status" className="text-right text-caption">
        {shown ? <span className="text-destructive">{shown}</span> : null}
        {recording && !shown ? (
          <span className="text-muted-foreground">Escape cancels.</span>
        ) : null}
      </p>
    </div>
  );
}
