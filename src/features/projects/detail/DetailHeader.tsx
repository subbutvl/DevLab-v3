import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  Code,
  Ellipsis,
  FolderOpen,
  Loader2,
  Pin,
  SquareTerminal,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef } from "react";
import { dropdownMenuParts } from "@/components/common/menuParts";
import { StackIcons } from "@/components/common/StackIcons";
import { StatusBadge } from "@/components/common/StatusBadge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { ProjectStatus } from "@/core/activity/status";
import type { Project } from "@/core/types";
import { cn } from "@/lib/utils";
import { REVEAL_LABEL } from "@/lib/utils/platform";
import { FavoriteButton } from "../FavoriteButton";
import { FlagBadge } from "@/components/common/FlagBadge";
import { ProjectMenuItems, type ProjectActions } from "../ProjectMenuItems";
import { whyUnavailable } from "../unavailable";

export interface DetailHeaderProps {
  project: Project;
  status: ProjectStatus | null;
  refreshing: boolean;
  actions: ProjectActions;
}

export function DetailHeader({ project, status, refreshing, actions }: DetailHeaderProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  // The row or palette entry that had focus is gone, so keyboard users continue here.
  useEffect(() => {
    heading.current?.focus();
  }, []);

  const reason = whyUnavailable(project);
  const iconActions: { icon: LucideIcon; label: string; run: (project: Project) => void }[] = [
    { icon: SquareTerminal, label: actions.terminalLabel, run: actions.openTerminal },
    { icon: FolderOpen, label: REVEAL_LABEL, run: actions.reveal },
  ];

  return (
    <header className="flex min-h-12 items-center gap-2 border-b px-3 py-2">
      <Button variant="ghost" size="icon-sm" asChild>
        <Link to="/projects" aria-label="Back to projects" title="Back to projects">
          <ArrowLeft aria-hidden />
        </Link>
      </Button>
      <StackIcons stacks={project.stacks} />
      <h1
        ref={heading}
        tabIndex={-1}
        title={project.name}
        className="truncate font-mono text-display outline-none"
      >
        {project.name}
      </h1>
      {project.archive ? (
        <FlagBadge label="Archived" tone="neutral" />
      ) : project.missing ? (
        <FlagBadge label="Missing" tone="warning" />
      ) : null}
      {status ? (
        <span className="shrink-0 text-small">
          <StatusBadge status={status} />
        </span>
      ) : null}
      <FavoriteButton
        project={project}
        size="icon-sm"
        onToggle={() => {
          actions.setFlag([project], "favorite", !project.favorite);
        }}
      />
      <Button
        variant="ghost"
        size="icon-sm"
        aria-pressed={project.pinned}
        aria-label={`Pin ${project.name}`}
        title={project.pinned ? "Unpin" : "Pin to the top"}
        onClick={() => {
          actions.setFlag([project], "pinned", !project.pinned);
        }}
      >
        <Pin
          aria-hidden
          className={cn(project.pinned ? "fill-current" : "text-muted-foreground")}
        />
      </Button>

      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        <Button
          disabled={reason !== null}
          title={reason ?? undefined}
          onClick={() => {
            actions.openEditor(project);
          }}
        >
          <Code aria-hidden />
          {actions.editorLabel(project)}
        </Button>
        {iconActions.map(({ icon: Icon, label, run }) => (
          <Button
            key={label}
            variant="outline"
            size="icon-sm"
            disabled={reason !== null}
            title={reason ?? label}
            aria-label={label}
            onClick={() => {
              run(project);
            }}
          >
            <Icon aria-hidden />
          </Button>
        ))}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="icon-sm"
              title="More actions"
              aria-label="More actions"
              aria-busy={refreshing}
            >
              {refreshing ? (
                <Loader2 className="animate-spin" aria-hidden />
              ) : (
                <Ellipsis aria-hidden />
              )}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <ProjectMenuItems
              parts={dropdownMenuParts}
              project={project}
              targets={[project]}
              actions={actions}
            />
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
