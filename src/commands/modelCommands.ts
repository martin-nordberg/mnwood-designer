/** Commands on model-level data: metadata and settings [MODEL-10, MEAS-04]. */

import type { ModelMeta, ModelSettings, StockInventory, Vec3 } from "../model/types.ts";
import { defineCommand } from "./command.ts";

export const setMeta = defineCommand<Partial<Pick<ModelMeta, "title" | "description" | "notes">>>({
  id: "model.setMeta",
  label: (a) => (a.title !== undefined ? "Rename model" : "Edit model notes"),
  apply(draft, args) {
    Object.assign(draft.meta, args);
    return undefined;
  },
});

/** Units are fixed at creation [MODEL-04]; every other setting can change. */
export const setSettings = defineCommand<Partial<Omit<ModelSettings, "units">>>({
  id: "model.setSettings",
  label: () => "Change model settings",
  apply(draft, args) {
    if ("units" in args) return { error: "A model's units can't be changed." };
    Object.assign(draft.settings, args);
    return undefined;
  },
});

/** Move the UCS origin [MODEL-02]: translation only; stored geometry is unchanged. */
export const setUcsOrigin = defineCommand<{ origin: Vec3 }>({
  id: "model.setUcsOrigin",
  label: (a) => (a.origin.every((v) => v === 0) ? "Reset origin" : "Set origin"),
  apply(draft, args) {
    if (!args.origin.every(Number.isFinite)) return { error: "The origin must be a point." };
    draft.ucsOrigin = [args.origin[0], args.origin[1], args.origin[2]];
    return undefined;
  },
});

/** Replace the stock inventory [OUT-10]: boards and sheets on hand, the kerf, how sheets are cut. */
export const setStock = defineCommand<{ stock: StockInventory; what?: string }>({
  id: "model.setStock",
  label: (a) => a.what ?? "Edit stock",
  apply(draft, args) {
    const s = args.stock;
    const bad = [...s.boards, ...s.sheets].some(
      (b) =>
        !(b.length > 0) ||
        !(b.thickness > 0) ||
        ("width" in b && b.width !== undefined && !(b.width > 0)) ||
        !(Number.isInteger(b.count) && b.count >= 0),
    );
    if (bad || !(s.kerf >= 0)) return { error: "Stock needs positive sizes and whole counts." };
    draft.stock = structuredClone(s);
    if (!draft.stock.sheetCuts) delete draft.stock.sheetCuts;
    for (const b of draft.stock.boards) if (b.width === undefined) delete b.width;
    return undefined;
  },
});
