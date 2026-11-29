import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AppProviders } from "@/app/AppProviders";
import "./index.css";

async function start(): Promise<void> {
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
