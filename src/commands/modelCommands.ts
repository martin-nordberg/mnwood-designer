/** Commands on model-level data: metadata and settings [MODEL-10, MEAS-04]. */

import type { ModelMeta, ModelSettings } from "../model/types.ts";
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
