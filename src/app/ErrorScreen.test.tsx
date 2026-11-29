import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AppError, formatErrorDetails } from "@/lib/ipc/errors";
import { ErrorScreen } from "./ErrorScreen";

describe("ErrorScreen", () => {
  it("formats code, message and detail", () => {
    expect(formatErrorDetails(new AppError("IO", "Read failed", "os error 5"))).toBe(
      "IO: Read failed\n\nos error 5",
    );
  });

  it("copies the details to the clipboard", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    render(<ErrorScreen error={new AppError("IO", "Read failed")} />);

    await user.click(screen.getByRole("button", { name: /copy details/i }));

    expect(writeText).toHaveBeenCalledWith("IO: Read failed");
    expect(screen.getByRole("button", { name: /copied/i })).toBeInTheDocument();
  });

  it("calls reset on Try again", async () => {
    const user = userEvent.setup();
    const reset = vi.fn();
    render(<ErrorScreen error={new Error("x")} reset={reset} />);

    await user.click(screen.getByRole("button", { name: /try again/i }));

    expect(reset).toHaveBeenCalledOnce();
  });
});
