import { useQuery, useQueryClient } from "@tanstack/react-query";
import { applyKit, previewKit, type ApplyIO, type ApplyRequest } from "@/core/kits/apply";
import { readKit, type KitDetails } from "@/core/kits/kit";
import type { ExistingFile, SourceFile } from "@/core/kits/plan";
import type { PlaceholderValues } from "@/core/kits/render";
import type { Project } from "@/core/types";
import { stackLabel } from "@/features/projects";
import { AppError } from "@/lib/ipc/errors";
import { openFile, type FileContent } from "@/lib/ipc/files";
import { applyFiles, getSources, listKits, saveManifest } from "@/lib/ipc/kits";
import { openLibraryFile } from "@/lib/ipc/library";
import { queryKeys } from "@/lib/queryKeys";

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export function useKits(enabled = true) {
  return useQuery({
    enabled,
    queryKey: queryKeys.library.kits,
    queryFn: async () => {
      const { kits, incomplete } = await listKits();
      return {
        kits: kits
          .map(readKit)
          .sort((a, b) => collator.compare(a.name, b.name) || collator.compare(a.slug, b.slug)),
        incomplete,
      };
    },
    staleTime: 0,
  });
}

/** What the placeholders stand for in this project. */
export function placeholderValues(project: Project): PlaceholderValues {
  const main = project.stacks.find((stack) => stack.stack === project.primaryStack);
  const stack = main ?? project.stacks[0];
  return {
    "project.name": project.name,
    "project.stack": stack ? stackLabel(stack) : "",
    "project.description": project.description,
  };
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

const NOT_TEXT = "It isn't UTF-8 text up to 1 MB.";

async function readSource(path: string): Promise<SourceFile> {
  try {
    const { content } = await openLibraryFile(path);
    return content.kind === "text"
      ? { kind: "text", text: content.text }
      : { kind: "problem", message: `In the library: ${NOT_TEXT}` };
  } catch (error) {
    return { kind: "problem", message: `In the library: ${messageOf(error)}` };
  }
}

function existingFile(content: FileContent): ExistingFile {
  if (content.kind === "folder") return { kind: "problem", message: "There is a folder here." };
  if (content.kind !== "text") return { kind: "problem", message: `In the project: ${NOT_TEXT}` };
  if (content.locked === "readOnly") return { kind: "problem", message: "It's read-only." };
  return { kind: "text", text: content.text, version: content.version };
}

async function readTarget(project: string, path: string): Promise<ExistingFile> {
  try {
    return existingFile((await openFile(project, path)).content);
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") return { kind: "none" };
    return { kind: "problem", message: messageOf(error) };
  }
}

/** Everything that applying to this project needs. */
export function kitIO(project: string): ApplyIO {
  return {
    readSource: ({ itemId, file }) => readSource(`items/${itemId}/${file}`),
    readTarget: (path) => readTarget(project, path),
    getSources,
    writeFiles: async (files) => {
      const { written, failed } = await applyFiles(project, files);
      return {
        written,
        failed: failed ? { path: failed.path, message: failed.error.message } : null,
      };
    },
    saveManifest: (text, expected) => saveManifest(project, text, expected),
  };
}

/** What is applied: a kit, or updates of tracked files. */
export interface ApplySource {
  /** Different for each kit or set of updates. */
  key: string;
  kit: KitDetails;
  /** The slug of the kit that each path belongs to. */
  kitOf: (path: string) => string;
  isUpdate: boolean;
}

/** Only read again when asked: choices belong to exactly what was shown. */
export function usePreview({ key, kit }: ApplySource, project: Project) {
  return useQuery({
    queryKey: queryKeys.kitPreview(key, project.id),
    queryFn: () => previewKit(kit, placeholderValues(project), kitIO(project.path)),
    staleTime: Infinity,
    gcTime: 0,
    refetchOnMount: "always",
    refetchOnReconnect: false,
  });
}

/** Applies a kit, then reads what may have changed in the project. */
export function useApplyKit(project: Project) {
  const queryClient = useQueryClient();
  return async (request: ApplyRequest) => {
    try {
      return await applyKit(request, kitIO(project.path));
    } finally {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.files.project(project.path) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.git.repo(project.path) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.readme(project.path) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.context.all }),
      ]);
    }
  };
}
