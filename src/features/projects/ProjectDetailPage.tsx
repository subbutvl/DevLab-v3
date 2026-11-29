import { Link } from "@tanstack/react-router";
import { ArrowLeft, FolderX } from "lucide-react";
import { EmptyState } from "@/components/common/EmptyState";
import { PageHeader } from "@/components/common/PageHeader";
import { Button } from "@/components/ui/button";

export interface ProjectDetailPageProps {
  projectId: string;
}

/** Project lookup arrives with the database (M4); until then every id is unknown. */
export function ProjectDetailPage({ projectId }: ProjectDetailPageProps) {
  return (
    <>
      <PageHeader title="Project" />
      <div className="min-h-0 flex-1 overflow-auto">
        <EmptyState
          icon={FolderX}
          title="Project not found"
          hint={`No project with id ${projectId} is registered in DevLab.`}
          action={
            <Button variant="outline" asChild>
              <Link to="/projects">
                <ArrowLeft aria-hidden />
                Back to projects
              </Link>
            </Button>
          }
        />
      </div>
    </>
  );
}
