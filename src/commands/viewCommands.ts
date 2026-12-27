/** Saved views [VIEW-08]: a named camera, the parts shown, the explode, X-ray and section. */

import type { SavedView, ViewId } from "../model/types.ts";
import { defineCommand } from "./command.ts";

/** Save a view, or replace the one with its ID. */
export const saveView = defineCommand<{ view: SavedView }>({
  id: "view.save",
  label: (a, m) =>
    m.savedViews[a.view.id] ? `Update view ${a.view.name}` : `Save view ${a.view.name}`,
  apply(draft, args) {
    const name = args.view.name.trim();
    if (!name) return { error: "A saved view needs a name." };
    if (!(args.view.camera.unitsPerPx > 0)) return { error: "The view has no zoom." };
    draft.savedViews[args.view.id] = { ...structuredClone(args.view), name };
    return undefined;
  },
});

export const renameView = defineCommand<{ id: ViewId; name: string }>({
  id: "view.rename",
  label: (a) => `Rename view to ${a.name}`,
  apply(draft, args) {
    const v = draft.savedViews[args.id];
    if (!v) return { error: "That saved view is gone." };
    const name = args.name.trim();
    if (!name) return { error: "A saved view needs a name." };
    v.name = name;
    return undefined;
  },
});

/** Delete a saved view; sheet views drawn from it keep its direction as a standard view or iso. */
export const deleteView = defineCommand<{ id: ViewId }>({
  id: "view.delete",
  label: (a, m) => `Delete view ${m.savedViews[a.id]?.name ?? ""}`.trim(),
  apply(draft, args) {
    const v = draft.savedViews[args.id];
    if (!v) return { error: "That saved view is gone." };
    const fallback = v.camera.kind === "free" ? "iso" : v.camera.kind;
    for (const sheet of draft.sheets ?? [])
      for (const sv of sheet.views)
        if (sv.source === args.id) {
          sv.source = fallback;
          if (sv.explode === undefined && v.explode > 0) sv.explode = v.explode;
        }
    delete draft.savedViews[args.id];
    return undefined;
  },
});

/** Show and hide parts as a saved view had them; parts it doesn't know are left alone. */
export const showViewParts = defineCommand<{ id: ViewId }>({
  id: "view.showParts",
  label: (a, m) => `Restore view ${m.savedViews[a.id]?.name ?? ""}`.trim(),
  apply(draft, args) {
    const v = draft.savedViews[args.id];
    if (!v) return { error: "That saved view is gone." };
    for (const [id, visible] of Object.entries(v.visibility)) {
      const inst = draft.instances[id as keyof typeof draft.instances];
      if (inst && inst.visible !== visible) inst.visible = visible;
    }
    return undefined;
  },
});
