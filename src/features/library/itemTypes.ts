import {
  Bot,
  FileText,
  MessageSquareText,
  Palette,
  Plug,
  Scale,
  Shapes,
  type LucideIcon,
} from "lucide-react";
import type { ItemType } from "@/core/context/patterns";

export const ITEM_TYPE_INFO: Record<ItemType, { label: string; Icon: LucideIcon }> = {
  rules: { label: "Rules", Icon: Scale },
  "spec-template": { label: "Specs", Icon: FileText },
  "design-system": { label: "Design systems", Icon: Palette },
  prompt: { label: "Prompts and skills", Icon: MessageSquareText },
  agent: { label: "Agents", Icon: Bot },
  "mcp-config": { label: "MCP settings", Icon: Plug },
  other: { label: "Other", Icon: Shapes },
};
