import { Cloud, GitBranch, Tag, type LucideIcon } from "lucide-react";
import type { Label, LabelKind } from "@/core/git/history";

const KINDS: Record<LabelKind, { Icon: LucideIcon; name: string }> = {
  head: { Icon: GitBranch, name: "Current commit" },
  branch: { Icon: GitBranch, name: "Branch" },
  remote: { Icon: Cloud, name: "Remote branch" },
  tag: { Icon: Tag, name: "Tag" },
};

/** The name of a branch or tag. Fills its container at most. */
export function CommitLabel({ label }: { label: Label }) {
  const { Icon, name } = KINDS[label.kind];
  return (
    <span
      title={`${name}: ${label.name}`}
      className="flex max-w-full items-center gap-1 rounded border bg-background px-1 font-mono text-caption"
    >
      <Icon role="img" aria-label={name} className="size-3 shrink-0" />
      <span className="truncate">{label.name}</span>
    </span>
  );
}
