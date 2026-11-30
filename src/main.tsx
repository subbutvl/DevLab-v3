import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AppProviders } from "@/app/AppProviders";
import "./index.css";

/**
 * With Tauri's file-drop handler off (tauri.conf.json → dragDropEnabled; needed for
 * dragging workspaces on Windows), a dropped file would replace the app with that file.
 */
function ignoreFileDrops(): void {
  for (const type of ["dragover", "drop"] as const) {
    window.addEventListener(type, (event) => {
      if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
    });
  }
}

async function start(): Promise<void> {
  ignoreFileDrops();

  if (import.meta.env.MODE === "mock") {
    const { installMockIpc } = await import("@/lib/ipc/mock");
    installMockIpc();
  }

  const container = document.getElementById("root");
  if (!container) throw new Error("Missing #root element");

  createRoot(container).render(
    <StrictMode>
      <AppProviders />
    </StrictMode>,
  );
}

void start();
