import { z } from "zod";

export const appErrorCodeSchema = z.enum([
  "NOT_ALLOWED",
  "NOT_FOUND",
  "TIMEOUT",
  "GIT_FAILED",
  "LAUNCH_FAILED",
  "INVALID_INPUT",
  "NOT_TRUSTED",
  "CONFLICT",
  "CANCELLED",
  "IO",
]);

export const appErrorSchema = z.object({
  code: appErrorCodeSchema,
  message: z.string(),
  detail: z.string().optional(),
});

export type AppErrorCode = z.infer<typeof appErrorCodeSchema>;

/** Error raised by any IPC wrapper. Mirrors Rust's `AppError` ({ code, message, detail }). */
export class AppError extends Error {
  readonly code: AppErrorCode | "UNKNOWN";
  readonly detail: string | undefined;

  constructor(code: AppErrorCode | "UNKNOWN", message: string, detail?: string) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.detail = detail;
  }
}

/** Normalizes anything thrown by `invoke()` (or a zod parse) into an AppError. */
export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  const parsed = appErrorSchema.safeParse(error);
  if (parsed.success)
    return new AppError(parsed.data.code, parsed.data.message, parsed.data.detail);
  if (error instanceof z.ZodError) {
    return new AppError("UNKNOWN", "Unexpected response from the app backend.", error.message);
  }
  if (error instanceof Error) return new AppError("UNKNOWN", error.message, error.stack);
  return new AppError("UNKNOWN", typeof error === "string" ? error : "Unknown error");
}

/** Text for "Copy details" buttons: "CODE: message", then the detail if any. */
export function formatErrorDetails(error: unknown): string {
  const appError = toAppError(error);
  const summary = `${appError.code}: ${appError.message}`;
  return appError.detail ? `${summary}\n\n${appError.detail}` : summary;
}
