import { Input } from "@/components/ui/input";
import type { ScanRoot } from "@/core/types";
import type { WorkspaceWithCount } from "@/db/workspaces";
import { Choice } from "./Choice";

interface Location {
  rootId: string;
  folder: string;
  workspaceId: string;
}

export interface LocationFieldsProps {
  id: string;
  value: Location;
  roots: readonly ScanRoot[];
  workspaces: readonly WorkspaceWithCount[];
  disabled: boolean;
  onChange: (next: Partial<Location>) => void;
}

/** The scan root, a folder in it, and the workspace. */
export function LocationFields(props: LocationFieldsProps) {
  const { id, value, roots, workspaces, disabled, onChange } = props;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
      <Choice
        id={`${id}-root`}
        label="Scan root"
        value={value.rootId}
        disabled={disabled}
        options={roots.map((root) => ({ value: root.id, label: root.path }))}
        onChange={(rootId) => {
          onChange({ rootId });
        }}
      />
      <div className="flex min-w-0 flex-col gap-1">
        <label htmlFor={`${id}-folder`} className="text-small font-medium">
          Folder in it (optional)
        </label>
        <Input
          id={`${id}-folder`}
          className="font-mono"
          autoComplete="off"
          spellCheck={false}
          placeholder="apps/web"
          value={value.folder}
          disabled={disabled}
          aria-describedby={`${id}-folder-hint`}
          onChange={(event) => {
            onChange({ folder: event.target.value });
          }}
        />
        <p id={`${id}-folder-hint`} className="text-caption text-muted-foreground">
          This folder has to exist already.
        </p>
      </div>
      <Choice
        id={`${id}-workspace`}
        label="Workspace"
        value={value.workspaceId}
        disabled={disabled}
        options={workspaces.map((workspace) => ({ value: workspace.id, label: workspace.name }))}
        onChange={(workspaceId) => {
          onChange({ workspaceId });
        }}
      />
    </div>
  );
}
