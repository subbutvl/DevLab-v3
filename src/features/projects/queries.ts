import { useQuery } from "@tanstack/react-query";
import { getDb } from "@/db";
import { listProjects } from "@/db/projects";
import { queryKeys } from "@/lib/queryKeys";

export function useProjects() {
  return useQuery({
    queryKey: queryKeys.projects.list,
    queryFn: async () => listProjects(await getDb()),
  });
}
