import type { ReactNode } from "react";

export interface TagChipProps {
  tag: string;
  /** For example a remove button. */
  children?: ReactNode;
}

export function TagChip({ tag, children }: TagChipProps) {
  return (
    <span className="inline-flex min-w-0 items-center gap-0.5 rounded border px-1 font-mono text-caption">
      <span className="truncate" title={tag}>
        {tag}
      </span>
      {children}
    </span>
  );
}
