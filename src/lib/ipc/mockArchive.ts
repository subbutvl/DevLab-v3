import { emit } from "@tauri-apps/api/event";
import { z } from "zod";

/** Archiving in the browser build (SPEC-phase-7.md §8). Nothing on disk, only the answers. */

/** Set in localStorage: moving is refused, as if the archive folder were on another drive. */
const OTHER_DRIVE_KEY = "devlab.mock.archiveOtherDrive";
/** Set in localStorage: the path of a project with links, so it can't be zipped. */
const LINKS_KEY = "devlab.mock.archiveLinks";
/** Set in localStorage: how long zipping takes, in ms, so it can be cancelled. */
const SLOW_KEY = "devlab.mock.archiveSlow";

/** Where "Choose…" puts the archive folder, inside the first mock scan root. */
export const MOCK_ARCHIVE_FOLDER = "/mock/projects/archive";

const requestSchema = z.object({
  path: z.string(),
  kind: z.enum(["move", "zip"]),
  artifacts: z.array(z.string()),
  includeBuildFolders: z.boolean(),
});

function rejectWith(code: string, message: string, detail?: string): never {
  // eslint-disable-next-line @typescript-eslint/only-throw-error
  throw detail === undefined ? { code, message } : { code, message, detail };
}

export function createMockArchive() {
  let folder: string | null = null;
  /** Names taken in the archive folder. */
  const taken = new Set<string>();
  const running = new Map<string, { cancelled: boolean }>();

  function plan(args: unknown) {
    const request = requestSchema.parse(z.object({ request: z.unknown() }).parse(args).request);
    if (folder === null) rejectWith("INVALID_INPUT", "Choose an archive folder first.");
    const name = request.path.split("/").pop() ?? "project";
    const ext = request.kind === "zip" ? ".zip" : "";
    let destination = `${folder}/${name}${ext}`;
    for (let n = 2; taken.has(destination); n++) destination = `${folder}/${name}-${n}${ext}`;
    if (request.kind === "move" && localStorage.getItem(OTHER_DRIVE_KEY) !== null) {
      rejectWith(
        "CONFLICT",
        "The archive folder is on another drive, so the project can't be moved there. Zip it instead.",
      );
    }
    if (request.kind === "zip" && localStorage.getItem(LINKS_KEY) === request.path) {
      rejectWith(
        "CONFLICT",
        "It has links, which a zip can't keep. Move them out of the project, or move the project instead of zipping it.",
        "src/shared",
      );
    }
    const leftOut = request.kind === "zip" && !request.includeBuildFolders ? request.artifacts : [];
    return {
      request,
      plan: {
        kind: request.kind,
        destination,
        files: 120,
        bytes: (leftOut.length > 0 ? 3 : 40) * 1024 * 1024,
        leftOut,
      },
    };
  }

  return {
    getFolder() {
      return folder;
    },
    chooseFolder() {
      folder = MOCK_ARCHIVE_FOLDER;
      return folder;
    },
    check(args: unknown) {
      return plan(args).plan;
    },
    async run(args: unknown) {
      const { archiveId, destination } = z
        .object({ archiveId: z.string(), destination: z.string() })
        .parse(args);
      const { plan: current } = plan(args);
      if (current.destination !== destination) {
        rejectWith("CONFLICT", "The archive folder changed since it was checked. Check again.");
      }
      if (current.kind === "zip") {
        const state = { cancelled: false };
        running.set(archiveId, state);
        try {
          const slow = Number(localStorage.getItem(SLOW_KEY) ?? "0");
          const total = current.bytes;
          for (const step of ["zipping", "checking"] as const) {
            for (let part = 1; part <= 4; part++) {
              if (slow > 0) await new Promise((resolve) => setTimeout(resolve, slow / 8));
              if (state.cancelled) rejectWith("CANCELLED", "Archiving was cancelled.");
              await emit("archive://progress", {
                archiveId,
                step,
                doneBytes: (total * part) / 4,
                totalBytes: total,
              });
            }
          }
          await emit("archive://progress", {
            archiveId,
            step: "trashing",
            doneBytes: total,
            totalBytes: total,
          });
        } finally {
          running.delete(archiveId);
        }
      }
      taken.add(destination);
      return { path: destination, rootId: current.kind === "move" ? "mock-root" : null };
    },
    /** Shares `health_cancel` with measuring and cleanup. */
    cancel(id: string) {
      const state = running.get(id);
      if (state) state.cancelled = true;
      return state !== undefined;
    },
    reset() {
      folder = null;
    },
  };
}
