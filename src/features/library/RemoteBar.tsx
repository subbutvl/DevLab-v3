import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Cloud } from "lucide-react";
import { useId, useState, type SyntheticEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ensureTrust, useBusy, writeKey } from "@/features/git";
import { getLibraryRemote, LIBRARY_PROJECT, setLibraryRemote } from "@/lib/ipc/library";
import { queryKeys } from "@/lib/queryKeys";

/** The library's remote, and setting it as long as it wasn't used. */
export function RemoteBar() {
  const remote = useQuery({
    queryKey: queryKeys.library.remote,
    queryFn: getLibraryRemote,
    staleTime: 0,
  });
  const busy = useBusy(LIBRARY_PROJECT);
  const [editing, setEditing] = useState(false);
  const url = remote.data?.url ?? null;
  const problem = remote.data?.problem ?? null;

  return (
    <div className="flex min-h-11 items-center gap-2 border-b px-3 py-1.5 text-small">
      <Cloud className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      {remote.isError ? (
        <p role="alert" className="min-w-0 flex-1 text-destructive">
          Couldn&apos;t read the remote: {remote.error.message}
        </p>
      ) : url !== null ? (
        <p className="min-w-0 flex-1 truncate font-mono" title={url}>
          {url}
        </p>
      ) : (
        <p className="min-w-0 flex-1 text-muted-foreground">
          {remote.data ? "No remote. Set one to share the library or keep a copy of it." : null}
        </p>
      )}
      {remote.data ? (
        <Button
          variant="outline"
          size="sm"
          disabled={busy || problem !== null}
          title={problem ?? undefined}
          onClick={() => {
            setEditing(true);
          }}
        >
          {url === null ? "Set remote…" : "Change remote…"}
        </Button>
      ) : null}
      {editing ? (
        <RemoteDialog
          initial={url ?? ""}
          onClose={() => {
            setEditing(false);
          }}
        />
      ) : null}
    </div>
  );
}

interface RemoteDialogProps {
  initial: string;
  onClose: () => void;
}

function RemoteDialog({ initial, onClose }: RemoteDialogProps) {
  const id = useId();
  const queryClient = useQueryClient();
  const [url, setUrl] = useState(initial);
  const save = useMutation({
    // Nothing else changes the repository meanwhile.
    mutationKey: writeKey(LIBRARY_PROJECT),
    mutationFn: async (wanted: string) =>
      (await ensureTrust(queryClient, LIBRARY_PROJECT)) && (await setLibraryRemote(wanted)),
    onSuccess: (done) => {
      if (!done) return; // cancelled in a native dialog: what was typed stays
      toast.success("The remote is set", { description: "Nothing was sent yet." });
      onClose();
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.library.remote }),
        queryClient.invalidateQueries({ queryKey: queryKeys.git.repo(LIBRARY_PROJECT) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.git.trusted }),
      ]),
  });
  const wanted = url.trim();
  const canSave = wanted !== "" && wanted !== initial && !save.isPending;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !save.isPending) onClose();
      }}
    >
      <DialogContent>
        <form
          className="flex min-w-0 flex-col gap-3"
          onSubmit={(event: SyntheticEvent) => {
            event.preventDefault();
            if (canSave) save.mutate(wanted);
          }}
        >
          <DialogHeader>
            <DialogTitle className="text-title">The library&apos;s remote</DialogTitle>
            <DialogDescription className="text-small">
              Use an empty repository that you can push to. Nothing is sent until you push. After
              the first fetch or push, the remote can only be changed in a terminal.
            </DialogDescription>
          </DialogHeader>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor={id} className="text-small font-medium">
              Address (HTTPS or SSH)
            </label>
            <Input
              id={id}
              className="font-mono"
              value={url}
              maxLength={500}
              autoComplete="off"
              spellCheck={false}
              placeholder="https://example.com/me/library.git"
              onChange={(event) => {
                setUrl(event.target.value);
                save.reset();
              }}
            />
          </div>
          {save.isError ? (
            <p role="alert" className="text-small wrap-anywhere text-destructive">
              {save.error.message}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={save.isPending} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!canSave}>
              Continue…
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
