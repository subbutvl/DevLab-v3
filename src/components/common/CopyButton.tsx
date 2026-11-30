import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { toastError } from "@/lib/utils/toast";

export interface CopyButtonProps {
  /** For example "Copy path". */
  label: string;
  text: string;
  tabIndex?: number;
}

const COPIED_MS = 1_500;

/** Copies a text and shows a check mark for a moment. */
export function CopyButton({ label, text, tabIndex }: CopyButtonProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => {
      setCopied(false);
    }, COPIED_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [copied]);

  return (
    <Button
      variant="ghost"
      size="icon-xs"
      tabIndex={tabIndex}
      title={copied ? "Copied" : label}
      aria-label={copied ? "Copied" : label}
      onClick={() => {
        navigator.clipboard.writeText(text).then(
          () => {
            setCopied(true);
          },
          (error: unknown) => {
            toastError("Couldn't copy", error);
          },
        );
      }}
    >
      {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
    </Button>
  );
}
