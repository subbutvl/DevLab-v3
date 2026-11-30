import { useId } from "react";
import { WorkspaceDot } from "@/components/common/WorkspaceDot";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { WorkspaceWithCount } from "@/db/workspaces";

export interface WorkspaceSelectProps {
  label: string;
  workspaces: WorkspaceWithCount[];
  value: string;
  onChange: (id: string) => void;
}

export function WorkspaceSelect({ label, workspaces, value, onChange }: WorkspaceSelectProps) {
  const labelId = useId();
  return (
    <div className="flex items-center justify-between gap-3">
      <span id={labelId} className="text-small font-medium">
        {label}
      </span>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger size="sm" aria-labelledby={labelId} className="w-52">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {workspaces.map((workspace) => (
            <SelectItem key={workspace.id} value={workspace.id}>
              <WorkspaceDot color={workspace.color} />
              {workspace.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
