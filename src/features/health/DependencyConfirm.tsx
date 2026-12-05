import { AffectedList } from "@/components/common/AffectedList";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { pluralize } from "@/lib/utils/format";
import type { CheckTarget } from "./dependencyQueries";

export interface Skipped {
  name: string;
  reason: string;
}

export interface DependencyConfirmProps {
  targets: readonly CheckTarget[];
  /** Selected projects, or parts of them, that can't be checked. */
  skipped: readonly Skipped[];
  onConfirm: () => void;
  onClose: () => void;
}

const stackName = (target: CheckTarget) =>
  target.stack.root === "" ? target.project.name : `${target.project.name}/${target.stack.root}`;

/**
 * Says which registry each tool asks and what it sends, before anything runs (ADR-0014 §2,
 * SPEC-phase-7.md §1.5).
 */
export function DependencyConfirm({
  targets,
  skipped,
  onConfirm,
  onClose,
}: DependencyConfirmProps) {
  const tools = [...new Map(targets.map((target) => [target.check.tool, target.check])).values()];
  const projects = new Set(targets.map((target) => target.project.id)).size;
  return (
    <ConfirmDialog
      title={`Check the packages of ${pluralize(projects, "project")}?`}
      confirmLabel="Check"
      variant="default"
      onConfirm={onConfirm}
      onClose={onClose}
    >
      <p>
        This uses the network. Each project&apos;s package names and versions are sent to a package
        registry, which answers with newer versions and known vulnerabilities. Nothing is installed
        or changed.
      </p>
      {tools.map((check) => {
        const names = targets.filter((target) => target.check.tool === check.tool).map(stackName);
        return (
          <section key={check.tool} className="flex flex-col gap-1">
            <p>
              <span className="font-medium">{check.registry}</span>, through {check.program}. The
              project&apos;s or your own settings can name another registry.
            </p>
            <ul aria-label={`Commands of ${check.program}`} className="font-mono text-caption">
              {check.commands.map((command) => (
                <li key={command}>{command}</li>
              ))}
            </ul>
            <AffectedList label={`Checked with ${check.program}`} wrap names={names} />
          </section>
        );
      })}
      {skipped.length > 0 ? (
        <>
          <p>These aren&apos;t checked:</p>
          <AffectedList
            label="Not checked"
            wrap
            names={skipped.map((item) => `${item.name}: ${item.reason}`)}
          />
        </>
      ) : null}
    </ConfirmDialog>
  );
}
