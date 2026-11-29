import { FolderPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { ScanRootWithCount } from "@/db/scanRoots";

export interface FolderListProps {
  roots: ScanRootWithCount[];
  adding: boolean;
  onAdd: () => void;
  onRemove: (root: ScanRootWithCount) => void;
}

/** Chosen scan folders with remove buttons, plus "Add folder" (native picker in Rust). */
export function FolderList({ roots, adding, onAdd, onRemove }: FolderListProps) {
  return (
    <div className="flex flex-col gap-2">
      {roots.length > 0 ? (
        <ul className="flex flex-col divide-y rounded-md border">
          {roots.map((root) => (
            <li key={root.id} className="flex h-9 items-center justify-between gap-2 pr-1 pl-3">
              <span className="truncate font-mono text-small" title={root.path}>
                {root.path}
              </span>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Remove ${root.path}`}
                    onClick={() => {
                      onRemove(root);
                    }}
                  >
                    <X aria-hidden />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Remove folder</TooltipContent>
              </Tooltip>
            </li>
          ))}
        </ul>
      ) : null}
      <div>
        <Button variant="outline" onClick={onAdd} disabled={adding}>
          <FolderPlus aria-hidden />
          {adding ? "Choosing…" : "Add folder"}
        </Button>
      </div>
    </div>
  );
}
