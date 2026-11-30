export function LoadingFile() {
  return (
    <div role="status" aria-label="Loading the file" className="flex flex-col gap-2 p-4">
      <div className="h-4 w-1/2 animate-pulse rounded-md bg-muted" />
      <div className="h-4 w-1/3 animate-pulse rounded-md bg-muted" />
    </div>
  );
}
