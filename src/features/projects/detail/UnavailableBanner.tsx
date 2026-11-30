import { useNavigate } from "@tanstack/react-router";
import { FolderSearch, TriangleAlert } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { Project } from "@/core/types";
import { locateProject, type ProjectLocation } from "@/lib/ipc/project";
import { toastError } from "@/lib/utils/toast";
import { useRelocateProject } from "../queries";
import { LocateDialog } from "./LocateDialog";

export interface UnavailableBannerProps {
  project: Project;
  onRemove: () => void;
}

/** Says why a project's folder can't be used, and offers ways to fix it. */
export function UnavailableBanner({ project, onRemove }: UnavailableBannerProps) {
  const navigate = useNavigate();
  const relocate = useRelocateProject();
  const [choosing, setChoosing] = useState(false);
  const [location, setLocation] = useState<ProjectLocation | null>(null);

  if (!project.missing) {
    if (project.rootId !== null) return null;
    return (
      <Banner text="Its scan root was removed, so DevLab can't read this folder. Add the root again, then rescan.">
        <Button
          variant="outline"
          onClick={() => void navigate({ to: "/settings/$section", params: { section: "roots" } })}
        >
          Scan roots
        </Button>
      </Banner>
    );
  }

  const choose = () => {
    setChoosing(true);
    locateProject()
      .then(setLocation, (error: unknown) => {
        toastError("Couldn't use that folder", error);
      })
      .finally(() => {
        setChoosing(false);
      });
  };

  return (
    <>
      <Banner text="This project's folder is gone. If it was moved or renamed, show DevLab where it is now.">
        <Button variant="outline" disabled={choosing || relocate.isPending} onClick={choose}>
          <FolderSearch aria-hidden />
          Locate…
        </Button>
        <Button variant="outline" onClick={onRemove}>
          Remove from DevLab…
        </Button>
      </Banner>
      {location ? (
        <LocateDialog
          project={project}
          location={location}
          onClose={() => {
            setLocation(null);
          }}
          onConfirm={() => {
            setLocation(null);
            relocate.mutate(
              { project, location },
              {
                onSuccess: () => toast.success(`Found ${project.name}`),
                onError: (error) => {
                  toastError("Couldn't use that folder", error);
                },
              },
            );
          }}
        />
      ) : null}
    </>
  );
}

function Banner({ text, children }: { text: string; children: ReactNode }) {
  return (
    <div
      role="alert"
      className="flex items-center gap-2 border-b border-amber-500/40 bg-amber-500/10 px-4 py-2"
    >
      <TriangleAlert className="size-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
      <p className="flex-1 text-small">{text}</p>
      {children}
    </div>
  );
}
