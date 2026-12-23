/** Finishes [MAT-07, MAT-13]: paint or natural, per part; the model keeps the colors in use. */

import { unusedColors } from "../model/paint.ts";
import type { DefId, Finish, PaintColor } from "../model/types.ts";
import { defineCommand } from "./command.ts";

export const setFinish = defineCommand<{ defs: DefId[]; finish: Finish; color?: PaintColor }>({
  id: "definition.finish",
  label: (a) =>
    a.finish.kind === "paint" ? "Paint" : a.finish.kind === "stain" ? "Stain" : "Remove paint",
  apply(draft, args) {
    if (args.finish.kind === "paint") {
      const c = args.color ?? draft.colors[args.finish.colorId];
      if (!c || c.id !== args.finish.colorId)
        return { error: "That color isn't in the model or its palettes." };
      draft.colors[c.id] = structuredClone(c);
    }
    for (const id of new Set(args.defs)) {
      const def = draft.definitions[id];
      if (!def) return { error: "The part no longer exists." };
      def.finish = structuredClone(args.finish);
    }
    for (const id of unusedColors(draft)) delete draft.colors[id];
    return undefined;
  },
});
