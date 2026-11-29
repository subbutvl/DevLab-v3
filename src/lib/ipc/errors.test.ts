import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AppError, toAppError } from "./errors";

describe("toAppError", () => {
  it("keeps the code, message and detail of a Rust AppError payload", () => {
    const error = toAppError({ code: "NOT_ALLOWED", message: "Outside roots", detail: "C:\\x" });
    expect(error).toBeInstanceOf(AppError);
    expect(error.code).toBe("NOT_ALLOWED");
    expect(error.message).toBe("Outside roots");
    expect(error.detail).toBe("C:\\x");
  });

  it("returns an existing AppError unchanged", () => {
    const original = new AppError("IO", "disk");
    expect(toAppError(original)).toBe(original);
  });

  it("wraps zod failures as an unexpected backend response", () => {
    const result = z.string().safeParse(42);
    const error = toAppError(result.error);
    expect(error.code).toBe("UNKNOWN");
    expect(error.message).toMatch(/unexpected response/i);
  });

  it("wraps strings and unknown values", () => {
    expect(toAppError("boom").message).toBe("boom");
    expect(toAppError(null).message).toBe("Unknown error");
  });

  it("treats a payload with an unknown code as UNKNOWN", () => {
    expect(toAppError({ code: "NOPE", message: "x" }).code).toBe("UNKNOWN");
  });
});
