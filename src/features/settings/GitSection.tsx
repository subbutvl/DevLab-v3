import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { ErrorPanel } from "@/components/common/ErrorPanel";
import { Button } from "@/components/ui/button";
import { listTrusted, removeTrust } from "@/lib/ipc/gitChanges";
import { queryKeys } from "@/lib/queryKeys";
import { toastError } from "@/lib/utils/toast";

/** The repositories that DevLab may change (ADR-0008). They are added in the Git tab. */
export function GitSection() {
  const queryClient = useQueryClient();
  const trusted = useQuery({
    queryKey: queryKeys.git.trusted,
    queryFn: listTrusted,
    staleTime: 0,
  });
  const remove = useMutation({
    mutationFn: removeTrust,
    onError: (error) => {
      toastError("Couldn't remove the repository", error);
    },
    // The Git tab has to ask again.
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.git.all }),
  });
  const [asking, setAsking] = useState<string | null>(null);

  return (
    <section aria-labelledby="trusted-title" className="flex max-w-2xl flex-col gap-3">
      <div>
        <h2 id="trusted-title" className="text-title">
          Trusted repositories
        </h2>
        <p className="text-small text-muted-foreground">
          DevLab can change these with git when you ask for it, which can run their hooks and
          filters. Every other repository is only read. DevLab asks before it changes one for the
          first time.
        </p>
      </div>
      {trusted.isError ? (
        <ErrorPanel
          title="Couldn't load the list"
          error={trusted.error}
          onRetry={() => void trusted.refetch()}
        />
      ) : null}
      {trusted.data?.length === 0 ? (
        <p className="text-small text-muted-foreground">You haven't trusted any yet.</p>
      ) : null}
      {trusted.data && trusted.data.length > 0 ? (
        <ul aria-label="Trusted repositories" className="divide-y rounded-lg border">
          {trusted.data.map((path) => (
            <li key={path} className="flex min-h-10 items-center gap-2 px-3">
              <span className="min-w-0 flex-1 truncate font-mono text-small" title={path}>
                {path}
              </span>
              <Button
                variant="ghost"
                size="icon-xs"
                title="Remove"
                aria-label={`Remove ${path}`}
                disabled={remove.isPending}
                onClick={() => {
                  setAsking(path);
                }}
              >
                <Trash2 aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {asking !== null ? (
        <ConfirmDialog
          title="Stop trusting this repository?"
          confirmLabel="Remove"
          onConfirm={() => {
            remove.mutate(asking);
          }}
          onClose={() => {
            setAsking(null);
          }}
        >
          <p className="font-mono break-all text-foreground">{asking}</p>
          <p>
            DevLab asks again before it changes this repository. The repository itself doesn't
            change.
          </p>
        </ConfirmDialog>
      ) : null}
    </section>
  );
}
