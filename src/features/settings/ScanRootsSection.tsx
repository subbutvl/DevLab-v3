import { FolderPlus, ScanSearch, Trash2 } from "lucide-react";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { ScanRootWithCount } from "@/db/scanRoots";
import {
  ScanImportFlow,
  useAddScanRoot,
  useRemoveScanRoot,
  useScanRoots,
} from "@/features/scan-import";
import { useScanStore } from "@/lib/stores/scan";
import { formatDateTime, formatRelativeTime } from "@/lib/utils/format";
import { RemoveRootDialog } from "./RemoveRootDialog";

export function ScanRootsSection() {
  const roots = useScanRoots();
  const addRoot = useAddScanRoot();
  const removeRoot = useRemoveScanRoot();
  const [removing, setRemoving] = useState<ScanRootWithCount | null>(null);
  const [scanning, setScanning] = useState(false);
  const scanRunning = useScanStore((store) => store.activity !== null);
  const closeScan = useCallback(() => {
    setScanning(false);
  }, []);

  const list = roots.data ?? [];

  return (
    <section aria-labelledby="settings-roots" className="max-w-3xl">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <h2 id="settings-roots" className="text-title">
            Scan roots
          </h2>
          <p className="text-small text-muted-foreground">
            Folders DevLab scans for projects. It can only read files inside these folders.
          </p>
        </div>
        <div className="flex shrink-0 gap-1.5">
          <Button
            variant="outline"
            disabled={addRoot.isPending}
            onClick={() => {
              addRoot.mutate(undefined, {
                onError: (error) => toast.error(`Couldn't add the folder: ${error.message}`),
              });
            }}
          >
            <FolderPlus aria-hidden />
            Add folder
          </Button>
          <Button
            disabled={list.length === 0 || scanRunning}
            onClick={() => {
              setScanning(true);
            }}
          >
            <ScanSearch aria-hidden />
            Scan and import…
          </Button>
        </div>
      </div>

      {roots.isError ? (
        <p role="alert" className="text-small text-destructive">
          Couldn't load scan roots: {roots.error.message}
        </p>
      ) : list.length === 0 && !roots.isPending ? (
        <p className="rounded-md border p-3 text-small text-muted-foreground">
          No folders yet. Add one to start finding projects.
        </p>
      ) : (
        <table className="w-full rounded-md border text-body">
          <thead>
            <tr className="h-8 border-b text-left text-caption tracking-[0.05em] text-muted-foreground uppercase">
              <th className="px-3 font-medium">Path</th>
              <th className="px-2 font-medium">Last scanned</th>
              <th className="px-2 text-right font-medium">Projects</th>
              <th className="w-10" />
            </tr>
          </thead>
          <tbody>
            {list.map((root) => (
              <tr key={root.id} className="h-9 border-b last:border-b-0">
                <td className="max-w-md truncate px-3 font-mono text-small" title={root.path}>
                  {root.path}
                </td>
                <td
                  className="px-2 text-small text-muted-foreground tabular-nums"
                  title={formatDateTime(root.lastScannedAt)}
                >
                  {root.lastScannedAt ? formatRelativeTime(root.lastScannedAt) : "Never"}
                </td>
                <td className="px-2 text-right text-small tabular-nums">{root.projectCount}</td>
                <td className="px-1">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Remove ${root.path}`}
                        onClick={() => {
                          setRemoving(root);
                        }}
                      >
                        <Trash2 aria-hidden />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Remove folder</TooltipContent>
                  </Tooltip>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <RemoveRootDialog
        root={removing}
        onClose={() => {
          setRemoving(null);
        }}
        onConfirm={(root, removeProjects) => {
          setRemoving(null);
          removeRoot.mutate(
            { id: root.id, removeProjects },
            {
              onSuccess: () => toast.success("Folder removed"),
              onError: (error) => toast.error(`Couldn't remove the folder: ${error.message}`),
            },
          );
        }}
      />

      <Dialog open={scanning} onOpenChange={setScanning}>
        <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-190">
          <DialogHeader>
            <DialogTitle>Scan and import</DialogTitle>
            <DialogDescription>
              Known projects are updated; new ones are listed here for you to review.
            </DialogDescription>
          </DialogHeader>
          {scanning ? (
            <ScanImportFlow roots={list} onDone={closeScan} onCancel={closeScan} />
          ) : null}
        </DialogContent>
      </Dialog>
    </section>
  );
}
