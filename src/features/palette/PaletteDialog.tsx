import { useNavigate } from "@tanstack/react-router";
import { Search } from "lucide-react";
import { useEffect, useId, useState, type KeyboardEvent } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { searchPalette, type PaletteEntry } from "@/core/palette";
import type { Project } from "@/core/types";
import { useLauncher } from "@/features/launch";
import { useProjects, whyUnavailable } from "@/features/projects";
import { isMac } from "@/lib/utils/platform";
import { PaletteOption } from "./PaletteOption";
import { usePaletteCommands, type RunnableCommand } from "./usePaletteCommands";

export interface PaletteDialogProps {
  onClose: () => void;
  onNewWorkspace: () => void;
}

type OpenIn = "editor" | "details" | "terminal";

const entryKey = (entry: PaletteEntry<RunnableCommand>) =>
  entry.kind === "project" ? `project-${entry.project.id}` : `command-${entry.command.id}`;

/** Mount it to open it. Focus stays in the field; the arrow keys move through the list. */
export function PaletteDialog({ onClose, onNewWorkspace }: PaletteDialogProps) {
  const navigate = useNavigate();
  const launcher = useLauncher();
  const projects = useProjects();
  const commands = usePaletteCommands(onNewWorkspace);
  const listId = useId();
  const [openedAt] = useState(() => Date.now());
  const [query, setQuery] = useState("");
  const [position, setPosition] = useState(0);

  const entries = searchPalette(query, projects.data ?? [], commands, openedAt);
  const activeIndex = Math.min(position, entries.length - 1);
  const active = entries[activeIndex];
  const optionId = (index: number) => `${listId}-${String(index)}`;
  const activeId = active ? optionId(activeIndex) : undefined;

  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  const openProject = (project: Project, openIn: OpenIn) => {
    if (openIn === "details" || whyUnavailable(project) !== null) {
      void navigate({ to: "/projects/$projectId", params: { projectId: project.id } });
    } else if (openIn === "editor") launcher.openEditor(project);
    else launcher.openTerminal(project);
  };

  const run = (entry: PaletteEntry<RunnableCommand>, openIn: OpenIn) => {
    onClose();
    if (entry.kind === "command") entry.command.run();
    else openProject(entry.project, openIn);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || entries.length === 0) return;
    const { length } = entries;
    if (event.key === "ArrowDown") setPosition((activeIndex + 1) % length);
    else if (event.key === "ArrowUp") setPosition((activeIndex - 1 + length) % length);
    else if (event.key === "Enter" && active) {
      const openIn = event.ctrlKey || event.metaKey ? "details" : event.altKey ? "terminal" : null;
      if (!event.repeat) run(active, openIn ?? "editor");
    } else return;
    event.preventDefault();
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="top-[15%] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-140"
      >
        <DialogTitle className="sr-only">Command palette</DialogTitle>
        <DialogDescription className="sr-only">
          Find a project to open, or run a command.
        </DialogDescription>
        <div className="flex items-center gap-2 border-b px-3">
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <input
            type="text"
            role="combobox"
            aria-label="Search projects and commands"
            aria-expanded={entries.length > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeId}
            autoComplete="off"
            spellCheck={false}
            placeholder="Search projects and commands"
            className="h-10 w-full bg-transparent text-body outline-none placeholder:text-muted-foreground"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPosition(0);
            }}
            onKeyDown={onKeyDown}
          />
        </div>
        <div
          id={listId}
          role="listbox"
          aria-label="Projects and commands"
          className="max-h-80 overflow-y-auto p-1"
        >
          {entries.map((entry, index) => (
            <PaletteOption
              key={entryKey(entry)}
              id={optionId(index)}
              entry={entry}
              active={index === activeIndex}
              onHover={() => {
                setPosition(index);
              }}
              onSelect={() => {
                run(entry, "editor");
              }}
            />
          ))}
        </div>
        {entries.length === 0 ? (
          <p role="status" className="px-3 pb-4 text-center text-small text-muted-foreground">
            Nothing matches.
          </p>
        ) : null}
        {projects.isError ? (
          <p role="alert" className="px-3 pb-2 text-small text-destructive">
            Couldn't load projects: {projects.error.message}
          </p>
        ) : null}
        <Hints entry={active} editor={active ? editorLabel(active, launcher) : null} />
      </DialogContent>
    </Dialog>
  );
}

function editorLabel(
  entry: PaletteEntry<RunnableCommand>,
  launcher: ReturnType<typeof useLauncher>,
): string | null {
  return entry.kind === "project" ? (launcher.editorFor(entry.project)?.label ?? "editor") : null;
}

interface HintsProps {
  entry: PaletteEntry<RunnableCommand> | undefined;
  editor: string | null;
}

/** What the keys do for the highlighted entry. */
function Hints({ entry, editor }: HintsProps) {
  if (!entry) return null;
  let hints: [keys: string, action: string][];
  if (entry.kind === "command") hints = [["Enter", "Run"]];
  else {
    const reason = whyUnavailable(entry.project);
    hints =
      reason === null
        ? [
            ["Enter", `Open in ${editor ?? "editor"}`],
            [isMac ? "⌘ Enter" : "Ctrl+Enter", "Details"],
            [isMac ? "⌥ Enter" : "Alt+Enter", "Terminal"],
          ]
        : [["Enter", `Details. ${reason}`]];
  }
  return (
    <div className="flex gap-4 border-t px-3 py-2 text-caption text-muted-foreground">
      {hints.map(([keys, action]) => (
        <span key={keys} className="flex min-w-0 items-center gap-1.5">
          <kbd className="shrink-0 rounded border px-1 font-mono text-foreground">{keys}</kbd>
          <span className="truncate">{action}</span>
        </span>
      ))}
    </div>
  );
}
