import { providerFor } from "@/core/providers/registry";
import type { StackInfo } from "@/core/types";

/** The framework, or the stack's own name. */
export function stackLabel(stack: StackInfo): string {
  return stack.framework ?? providerFor(stack.stack)?.displayName ?? stack.stack;
}

/** Tells stacks with the same framework apart: "React · frontend/". */
export function stackTitle(stack: StackInfo): string {
  return stack.root ? `${stackLabel(stack)} · ${stack.root}/` : stackLabel(stack);
}
