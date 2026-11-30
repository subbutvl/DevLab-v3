import { useMemo, useState } from "react";
import { StackIcons } from "@/components/common/StackIcons";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { relativeTo } from "@/core/paths";
import type { ProjectDraft } from "@/core/types";
import { defaultImportWorkspace } from "@/core/workspaces";
import type { ImportItem } from "@/db/projects";
import type { ScanRootWithCount } from "@/db/scanRoots";
import type { WorkspaceWithCount } from "@/db/workspaces";
import { useDates } from "@/features/preferences";
import { formatDateTime, pluralize } from "@/lib/utils/format";

export interface ReviewTableProps {
  drafts: ProjectDraft[];
  roots: ScanRootWithCount[];
  workspaces: WorkspaceWithCount[];
  /** From the settings; null = chosen automatically. */
  defaultWorkspaceId: string | null;
  importing: boolean;
  onImport: (items: ImportItem[]) => void;
  onCancel: () => void;
}

/** Step 4 of onboarding (SPEC-phase-1.md §2): pick what to import and where. */
export function ReviewTable({
  drafts,
  roots,
  workspaces,
  defaultWorkspaceId,
  importing,
  onImport,
  onCancel,
}: ReviewTableProps) {
  const [selected, setSelected] = useState(() => new Set(drafts.map((draft) => draft.path)));
  const [workspaceId, setWorkspaceId] = useState(
    () => defaultImportWorkspace(workspaces, defaultWorkspaceId)?.id ?? "",
  );

  const formatDates = useDates();
  const rootPaths = useMemo(() => new Map(roots.map((root) => [root.id, root.path])), [roots]);
  const allSelected = selected.size === drafts.length;

  const toggle = (path: string, checked: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(path);
      else next.delete(path);
      return next;
    });
  };

  const submit = () => {
    onImport(
      drafts.filter((draft) => selected.has(draft.path)).map((draft) => ({ draft, workspaceId })),
    );
  };

  return (
    <div className="flex min-h-0 flex-col gap-3">
      <div className="min-h-0 overflow-auto rounded-md border">
        <table className="w-full text-body">
          <thead className="sticky top-0 bg-background/95 backdrop-blur">
            <tr className="h-8 border-b text-left text-caption tracking-[0.05em] text-muted-foreground uppercase">
              <th className="w-8 px-2">
                <Checkbox
                  aria-label={allSelected ? "Deselect all" : "Select all"}
                  checked={allSelected ? true : selected.size === 0 ? false : "indeterminate"}
                  onCheckedChange={(checked) => {
                    setSelected(checked === true ? new Set(drafts.map((d) => d.path)) : new Set());
                  }}
                />
              </th>
              <th className="px-2 font-medium">Name</th>
              <th className="px-2 font-medium">Stacks</th>
              <th className="px-2 font-medium">Path</th>
              <th className="px-2 font-medium">Activity</th>
            </tr>
          </thead>
          <tbody>
            {drafts.map((draft) => {
              const root = rootPaths.get(draft.rootId);
              const lastActivity = draft.activity?.lastActivityAt ?? draft.dirModifiedAt;
              const relative = root === undefined ? null : relativeTo(draft.path, root);
              return (
                <tr key={draft.path} className="h-9 border-b last:border-b-0 hover:bg-muted/60">
                  <td className="px-2">
                    <Checkbox
                      aria-label={`Import ${draft.name}`}
                      checked={selected.has(draft.path)}
                      onCheckedChange={(checked) => {
                        toggle(draft.path, checked === true);
                      }}
                    />
                  </td>
                  <td className="max-w-64 px-2 py-1">
                    <div className="truncate font-mono">{draft.name}</div>
                    {draft.description ? (
                      <div className="truncate text-small text-muted-foreground">
                        {draft.description}
                      </div>
                    ) : null}
                  </td>
                  <td className="px-2">
                    <StackIcons stacks={draft.stacks} />
                  </td>
                  <td className="max-w-72 truncate px-2 font-mono text-small text-muted-foreground">
                    {relative || draft.path}
                  </td>
                  <td
                    className="px-2 text-small whitespace-nowrap text-muted-foreground tabular-nums"
                    title={formatDateTime(lastActivity)}
                  >
                    {formatDates(lastActivity)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span id="import-workspace" className="text-small text-muted-foreground">
            Import into
          </span>
          <Select value={workspaceId} onValueChange={setWorkspaceId}>
            <SelectTrigger size="sm" aria-labelledby="import-workspace" className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {workspaces.map((workspace) => (
                <SelectItem key={workspace.id} value={workspace.id}>
                  {workspace.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex gap-1.5">
          <Button variant="outline" onClick={onCancel} disabled={importing}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={importing || selected.size === 0 || !workspaceId}>
            {importing ? "Importing…" : `Import ${pluralize(selected.size, "project")}`}
          </Button>
        </div>
      </div>
    </div>
  );
}
