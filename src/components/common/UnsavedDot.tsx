/** Marks a file or tab with unsaved changes. */
export function UnsavedDot() {
  return (
    <span
      role="img"
      aria-label="Unsaved changes"
      title="Unsaved changes"
      className="size-2 shrink-0 rounded-full bg-amber-500"
    />
  );
}
