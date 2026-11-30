import type { ComponentType, ReactNode } from "react";
import { ContextMenuItem, ContextMenuSeparator } from "@/components/ui/context-menu";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";

/**
 * Lets one component render the same actions in a ⋯ menu and a right-click menu, so the
 * two can't drift apart (DESIGN-SYSTEM.md §5 → Context menus).
 */
export interface MenuParts {
  Item: ComponentType<{
    children: ReactNode;
    disabled?: boolean;
    variant?: "default" | "destructive";
    onSelect?: () => void;
  }>;
  Separator: ComponentType;
}

export const dropdownMenuParts: MenuParts = {
  Item: DropdownMenuItem,
  Separator: DropdownMenuSeparator,
};

export const contextMenuParts: MenuParts = {
  Item: ContextMenuItem,
  Separator: ContextMenuSeparator,
};
