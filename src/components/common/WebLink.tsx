import type { ReactNode } from "react";
import { openLink } from "@/lib/ipc/links";
import { toastError } from "@/lib/utils/toast";

export interface WebLinkProps {
  url: string;
  children: ReactNode;
}

/**
 * Opens a web page in the system browser. It has no `href` on purpose: nothing, such as a
 * middle click, can make the app itself go to the page. The tooltip shows the real address.
 */
export function WebLink({ url, children }: WebLinkProps) {
  const open = () => {
    openLink(url).catch((error: unknown) => {
      toastError("Couldn't open the link", error);
    });
  };
  return (
    <a
      role="link"
      tabIndex={0}
      title={url}
      className="markdown-link"
      onClick={open}
      onKeyDown={(event) => {
        if (event.key === "Enter") open();
      }}
    >
      {children}
    </a>
  );
}
