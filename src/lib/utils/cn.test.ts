import { describe, expect, it } from "vitest";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "./cn";

describe("cn", () => {
  it.each(["display", "title", "body", "small", "caption", "micro"])(
    "keeps a text color next to text-%s",
    (size) => {
      expect(cn("text-primary-foreground", `text-${size}`)).toBe(
        `text-primary-foreground text-${size}`,
      );
      expect(cn(`text-${size}`, "text-muted-foreground")).toBe(
        `text-${size} text-muted-foreground`,
      );
    },
  );

  it("still lets a later size or color replace an earlier one", () => {
    expect(cn("text-small", "text-title")).toBe("text-title");
    expect(cn("text-lg", "text-title")).toBe("text-title");
    expect(cn("text-muted-foreground", "text-destructive")).toBe("text-destructive");
  });

  it.each(["xs", "sm", "md"] as const)("gives primary %s buttons readable text", (size) => {
    expect(cn(buttonVariants({ size })).split(" ")).toContain("text-primary-foreground");
  });
});
