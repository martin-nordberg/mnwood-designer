/**
 * The Select tool [SEL-10, SEL-20]: a click selects the part under the pointer, repeated clicks
 * on one spot step through stacked parts, Shift or Ctrl toggles, a click on empty space clears.
 */

import type { Tool, ToolContext } from "./tool.ts";

export function selectTool(ctx: ToolContext): Tool {
  const { selection, prefs } = ctx.session;
  return {
    id: "select",
    prompt: () =>
      selection.items().length
        ? "Drag a handle to change the selection; Shift-click adds or removes"
        : "Click a part to select it; Shift-click adds",
    onUp(p, click) {
      if (!click) return;
      const jitter =
        p.pointerType === "pen" ? prefs.current().jitter.pen : prefs.current().jitter.mouse;
      const hit = ctx.picker?.click(p.x, p.y, jitter);
      const toggle = p.shift || p.ctrl;
      if (!hit) {
        if (!toggle) selection.clear();
        return;
      }
      const item = { kind: "inst" as const, id: hit.instId };
      if (toggle) selection.toggle(item);
      else selection.set([item]);
    },
  };
}
