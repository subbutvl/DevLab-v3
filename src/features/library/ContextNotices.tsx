import { TriangleAlert } from "lucide-react";
import type { ContextResult } from "@/core/context/find";

/** What is missing from the list, and why. */
export function ContextNotices({ found }: { found: ContextResult }) {
  const { incomplete, problems } = found;
  if (incomplete.length === 0 && problems.length === 0) return null;
  return (
    <div
      role="status"
      className="flex gap-2 border-b border-amber-500/40 bg-amber-500/10 px-4 py-2 text-small"
    >
      <TriangleAlert className="size-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
      <div className="flex max-h-24 min-w-0 flex-col gap-1 overflow-auto" tabIndex={0}>
        {incomplete.length > 0 ? (
          <p className="wrap-anywhere">
            There may be more files in {incomplete.join(", ")}: a limit was reached.
          </p>
        ) : null}
        {problems.map(({ project, message }, index) => (
          <p key={`${String(index)}-${project}`} className="wrap-anywhere">
            {project} couldn't be read: {message}
          </p>
        ))}
      </div>
    </div>
  );
}
