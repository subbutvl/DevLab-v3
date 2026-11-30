import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getDesktopState, setShortcut, setTray } from "@/lib/ipc/desktop";
import { queryKeys } from "@/lib/queryKeys";
import { toastError } from "@/lib/utils/toast";

export function useDesktopState() {
  return useQuery({ queryKey: queryKeys.desktop, queryFn: getDesktopState });
}

/** Shows its own errors, next to the shortcut. */
export function useSetShortcut() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: setShortcut,
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.desktop }),
  });
}

export function useSetTray() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ tray, keepRunning }: { tray: boolean; keepRunning: boolean }) =>
      setTray(tray, keepRunning),
    onError: (error) => {
      toastError("Couldn't change the tray icon", error);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.desktop }),
  });
}
