import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/**
 * tailwind-merge must know our type scale (the `--text-*` tokens in index.css). Otherwise
 * it takes `text-small` for a text color and drops the real one, such as
 * `text-primary-foreground`. Keep this list in sync with index.css.
 */
const twMerge = extendTailwindMerge({
  extend: {
    theme: { text: ["display", "title", "body", "small", "caption", "micro"] },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
