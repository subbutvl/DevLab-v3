import { useQuery } from "@tanstack/react-query";
import { CircleCheck, CircleHelp, RotateCcw, TriangleAlert } from "lucide-react";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { Button } from "@/components/ui/button";
import { listTools, type ProjectTool } from "@/lib/ipc/tools";
import { queryKeys } from "@/lib/queryKeys";
import { cn } from "@/lib/utils";

/** The tools that new projects can need (SPEC-phase-4.md §2). Read-only. */
export function NewProjectsSection() {
  const tools = useQuery({ queryKey: queryKeys.tools, queryFn: listTools, staleTime: 0 });
  const checking = tools.isFetching;

  return (
    <section aria-labelledby="tools-title" className="flex max-w-2xl flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="tools-title" className="text-title">
            Tools for new projects
          </h2>
          <p className="text-small text-muted-foreground">
            DevLab uses these for new projects, but Git isn&apos;t used for them yet. Checking
            doesn&apos;t download, install or change anything.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          // Stays focusable while it checks, so the keyboard focus isn't lost.
          aria-disabled={checking}
          onClick={() => {
            if (!checking) void tools.refetch();
          }}
        >
          <RotateCcw aria-hidden />
          {checking ? "Checking…" : "Check again"}
        </Button>
      </div>
      {tools.isError ? (
        <ErrorPanel
          title="Couldn't look for the tools"
          error={tools.error}
          onRetry={() => void tools.refetch()}
        />
      ) : !tools.data ? (
        <div role="status" aria-label="Looking for the tools">
          <div className="h-40 animate-pulse rounded-lg bg-muted" />
        </div>
      ) : (
        <>
          <ul aria-label="Tools" className="divide-y rounded-lg border">
            {tools.data.map((tool) => (
              <ToolRow key={tool.id} tool={tool} />
            ))}
          </ul>
          <p className="text-caption text-muted-foreground">
            A tool that isn&apos;t found can still be installed in a folder that DevLab doesn&apos;t
            know. Restart DevLab after you install a tool or change the PATH. Scripts, and programs
            in your scan roots or library, are never used.
          </p>
        </>
      )}
    </section>
  );
}

const STATUS = {
  found: {
    label: "Found",
    Icon: CircleCheck,
    className: "text-emerald-700 dark:text-emerald-400",
  },
  notFound: { label: "Not found", Icon: CircleHelp, className: "text-muted-foreground" },
  problem: {
    label: "Can't be used",
    Icon: TriangleAlert,
    className: "text-amber-800 dark:text-amber-400",
  },
} as const;

function ToolRow({ tool }: { tool: ProjectTool }) {
  const { label, Icon, className } = STATUS[tool.status];
  return (
    <li className="flex items-center gap-3 px-3 py-2">
      <div className="flex min-w-0 flex-1 flex-col">
        <p className="flex items-baseline gap-2">
          <span className="text-body">{tool.label}</span>
          {tool.version ? (
            <span className="truncate font-mono text-caption text-muted-foreground">
              {tool.version}
            </span>
          ) : null}
        </p>
        <p className="text-caption text-muted-foreground">{tool.purpose}</p>
        {tool.path ? (
          <p className="truncate font-mono text-caption text-muted-foreground" title={tool.path}>
            {tool.path}
          </p>
        ) : null}
        {tool.problem ? (
          <p className="text-caption text-amber-800 dark:text-amber-400">{tool.problem}</p>
        ) : null}
      </div>
      <span className={cn("flex shrink-0 items-center gap-1.5 text-small", className)}>
        <Icon className="size-4" aria-hidden />
        {label}
      </span>
    </li>
  );
}
