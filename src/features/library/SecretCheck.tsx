import { ShieldAlert } from "lucide-react";
import { useId } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import type { SecretFinding } from "@/core/library/secrets";
import { pluralize } from "@/lib/utils/format";

export interface FoundSecret extends SecretFinding {
  /** In the item's details instead of its text. */
  inDetails: boolean;
}

export interface SecretCheckProps {
  findings: readonly FoundSecret[];
  /** The user said that none of them is a secret. */
  confirmed: boolean;
  onConfirm: (confirmed: boolean) => void;
}

/** What the secret check found (ADR-0009 §6). It never shows a whole secret. */
export function SecretCheck({ findings, confirmed, onConfirm }: SecretCheckProps) {
  const id = useId();
  if (findings.length === 0) {
    return (
      <p role="status" className="text-caption text-muted-foreground">
        No known kinds of secrets were found. This check can't find all of them.
      </p>
    );
  }
  return (
    <div
      role="alert"
      className="flex flex-col gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-2 text-small"
    >
      <p className="flex items-center gap-2 font-medium">
        <ShieldAlert className="size-4 shrink-0 text-destructive" aria-hidden />
        {pluralize(findings.length, "possible secret")}. The library may be shared, so remove them.
      </p>
      <ul
        aria-label="Possible secrets"
        tabIndex={0}
        className="max-h-24 overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {findings.map((finding, index) => (
          <li key={index} className="flex flex-wrap gap-x-2">
            <span className="tabular-nums">
              {finding.inDetails ? "Details" : `Line ${String(finding.line)}`}
            </span>
            <span>{finding.kind}</span>
            <span className="font-mono text-muted-foreground">{finding.hint}</span>
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-2">
        <Checkbox
          id={id}
          checked={confirmed}
          onCheckedChange={(checked) => {
            onConfirm(checked === true);
          }}
        />
        <label htmlFor={id}>I checked them. None of these is a secret.</label>
      </div>
    </div>
  );
}
