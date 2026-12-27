/** The viewport tools by ID; tools not built yet fall back to Select. */

import type { ToolId } from "../app/ui.ts";
import { createTool } from "./create.tsx";
import { duplicateTool } from "./duplicate.tsx";
import { jointTool } from "./joint.tsx";
import { measureTool } from "./measure.tsx";
import { mirrorTool } from "./mirror.tsx";
import { originTool } from "./origin.tsx";
import { sectionTool } from "./section.tsx";
import { selectTool } from "./select.tsx";
import { shapeTool } from "./shape.tsx";
import type { Tool, ToolContext } from "./tool.ts";

export function toolFactories(ctx: ToolContext): Partial<Record<ToolId, () => Tool>> {
  return {
    select: () => selectTool(ctx),
    create: () => createTool(ctx),
    origin: () => originTool(ctx),
    joint: () => jointTool(ctx),
    duplicate: () => duplicateTool(ctx),
    mirror: () => mirrorTool(ctx),
    shape: () => shapeTool(ctx),
    measure: () => measureTool(ctx),
    section: () => sectionTool(ctx),
  };
}
