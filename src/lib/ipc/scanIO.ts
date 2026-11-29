import type { ScanIO } from "@/core/scanning/pipeline";
import { AppError } from "./errors";
import { readTextFile, statPaths } from "./fs";

/** The real I/O for `core/scanning`: Rust's fs_read_text and fs_stat. */
export function createScanIO(): ScanIO {
  return {
    async readText(path, maxBytes) {
      try {
        return (await readTextFile(path, maxBytes)).content;
      } catch (error) {
        // Missing files are normal during detection; anything else is a real failure.
        if (error instanceof AppError && error.code === "NOT_FOUND") return null;
        throw error;
      }
    },
    async exists(paths) {
      const stats = await statPaths(paths);
      return stats.map((stat) => stat.exists);
    },
  };
}
