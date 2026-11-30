import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { trayProjects } from "@/core/tray";
import { useProjects, whyUnavailable } from "@/features/projects";
import { onOpenProject, setTrayProjects } from "@/lib/ipc/desktop";
import { toastError } from "@/lib/utils/toast";

/**
 * Keeps the tray's projects up to date, and opens the one that's chosen there. Mounted once
 * in the app shell.
 */
export function TrayProjects() {
  const navigate = useNavigate();
  const projects = useProjects();
  /** What was sent last, so a refresh that changes nothing for the tray isn't sent. */
  const sent = useRef("");

  useEffect(() => {
    if (!projects.data) return;
    const list = trayProjects(projects.data.filter((project) => whyUnavailable(project) === null));
    const text = JSON.stringify(list);
    if (text === sent.current) return;
    sent.current = text;
    setTrayProjects(list).catch((error: unknown) => {
      sent.current = "";
      toastError("Couldn't update the tray menu", error);
    });
  }, [projects.data]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    onOpenProject((projectId) => {
      void navigate({ to: "/projects/$projectId", params: { projectId } });
    }).then(
      (stop) => {
        if (disposed) stop();
        else unlisten = stop;
      },
      (error: unknown) => {
        toastError("Projects can't be opened from the tray", error);
      },
    );
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [navigate]);

  return null;
}
