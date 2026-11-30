export interface AffectedListProps {
  label: string;
  names: readonly string[];
}

/** The items a confirmation will change; scrolls when long (DESIGN-SYSTEM.md → Confirmations). */
export function AffectedList({ label, names }: AffectedListProps) {
  return (
    <ul
      aria-label={label}
      tabIndex={0}
      className="max-h-40 overflow-auto rounded-md border bg-muted/40 px-2 py-1 text-left font-mono text-small text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {names.map((name, index) => (
        // Different projects can share a folder name.
        <li key={`${String(index)}-${name}`} className="truncate py-0.5">
          {name}
        </li>
      ))}
    </ul>
  );
}
