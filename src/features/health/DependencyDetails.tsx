import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { DependencyRow, StackRow } from "@/core/health/dependencies";
import type { OutdatedPackage, VulnerablePackage } from "@/core/providers/types";
import type { Project } from "@/core/types";
import { formatDateTime } from "@/lib/utils/format";
import { SEVERITY_LABELS } from "./dependencyLabels";

export interface DependencyDetailsProps {
  row: DependencyRow<Project>;
  onClose: () => void;
}

const cell = "px-2 py-1 align-top";

function OutdatedList({ packages }: { packages: readonly OutdatedPackage[] }) {
  if (packages.length === 0) return <p className="text-muted-foreground">No outdated packages.</p>;
  return (
    <table className="w-full text-small">
      <caption className="sr-only">Outdated packages</caption>
      <thead className="text-left text-caption text-muted-foreground">
        <tr className="border-b">
          {["Package", "Used", "Wanted", "Latest"].map((label) => (
            <th key={label} scope="col" className="px-2 py-1 font-medium">
              {label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {packages.map((pkg) => (
          <tr key={pkg.name} className="border-b last:border-b-0">
            <th scope="row" className={`${cell} text-left font-mono font-normal break-all`}>
              {pkg.name}
              {pkg.dev ? <span className="ml-1 font-sans text-muted-foreground">(dev)</span> : null}
            </th>
            <td className={`${cell} font-mono`}>{pkg.current ?? "Not installed"}</td>
            <td className={`${cell} font-mono`}>{pkg.wanted ?? "–"}</td>
            <td className={`${cell} font-mono`}>
              {pkg.latest}
              {pkg.major ? (
                <span className="ml-1 font-sans text-amber-700 dark:text-amber-400">Major</span>
              ) : null}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function VulnerableList({ packages }: { packages: readonly VulnerablePackage[] }) {
  if (packages.length === 0) {
    return <p className="text-muted-foreground">No known vulnerabilities.</p>;
  }
  return (
    <table className="w-full text-small">
      <caption className="sr-only">Vulnerable packages</caption>
      <thead className="text-left text-caption text-muted-foreground">
        <tr className="border-b">
          {["Package", "Severity", "Used", "Advisories"].map((label) => (
            <th key={label} scope="col" className="px-2 py-1 font-medium">
              {label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {packages.map((pkg) => (
          <tr key={`${pkg.name}@${pkg.version ?? ""}`} className="border-b last:border-b-0">
            <th scope="row" className={`${cell} text-left font-mono font-normal break-all`}>
              {pkg.name}
              {pkg.version ? ` ${pkg.version}` : ""}
            </th>
            <td className={cell}>{SEVERITY_LABELS[pkg.severity]}</td>
            <td className={cell}>
              {pkg.direct === null ? "–" : pkg.direct ? "Directly" : "Through another package"}
            </td>
            <td className={cell}>
              <ul className="flex flex-col gap-0.5">
                {pkg.advisories.map((advisory, index) => (
                  <li key={`${advisory.title}-${String(index)}`} className="break-all">
                    {advisory.title}
                    {advisory.url && advisory.url !== advisory.title ? (
                      <span className="block font-mono text-caption text-muted-foreground">
                        {advisory.url}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function StackSection({ stack, many }: { stack: StackRow; many: boolean }) {
  const { last } = stack;
  if (last === null) return null;
  const title = stack.stack.root === "" ? "The project's folder" : stack.stack.root;
  return (
    <section className="flex flex-col gap-2">
      {many ? <h3 className="font-medium">{title}</h3> : null}
      <p className="text-caption text-muted-foreground">
        Checked {formatDateTime(last.checkedAt)} with {stack.check?.program ?? "its tool"}
      </p>
      {last.report.ok ? (
        <>
          <h4 className="text-caption font-medium">Outdated</h4>
          <OutdatedList packages={last.report.outdated} />
          <h4 className="text-caption font-medium">Vulnerable</h4>
          <VulnerableList packages={last.report.vulnerable} />
        </>
      ) : (
        <div role="alert" className="rounded-md border border-destructive/40 p-3">
          <p className="font-medium">{last.report.message}</p>
          {last.report.detail ? (
            <pre className="mt-1 max-h-40 overflow-auto font-mono text-caption whitespace-pre-wrap">
              {last.report.detail}
            </pre>
          ) : null}
        </div>
      )}
    </section>
  );
}

/** The packages that the last checks found (SPEC-phase-7.md §9). Links are text only. */
export function DependencyDetails({ row, onClose }: DependencyDetailsProps) {
  const checked = row.stacks.filter((stack) => stack.last !== null);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-180">
        <DialogHeader>
          <DialogTitle className="text-title">Packages of {row.project.name}</DialogTitle>
          <DialogDescription className="text-small">
            From the last check. Check again for current results.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4 text-small">
          {checked.map((stack) => (
            <StackSection
              key={`${stack.stack.stack}:${stack.stack.root}`}
              stack={stack}
              many={checked.length > 1}
            />
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
