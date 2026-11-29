import { FolderSearch } from "lucide-react";
import { EmptyState } from "@/components/common/EmptyState";
import { PageHeader } from "@/components/common/PageHeader";

export function ProjectsPage() {
  return (
    <>
      <PageHeader title="Projects" />
      <div className="min-h-0 flex-1 overflow-auto">
        <EmptyState
          icon={FolderSearch}
          title="No projects yet"
          hint="Add a folder to scan and DevLab will list the projects it finds here."
        />
      </div>
    </>
  );
}
