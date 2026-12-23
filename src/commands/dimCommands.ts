/** Dimension overrides [DIM-03, DIM-07, DIM-08]: a dragged offset or a deletion, kept by key. */

import type { DimOverride } from "../model/types.ts";
import { defineCommand } from "./command.ts";

/** Set (or with no override, clear) one dimension's override. */
export const setDimOverride = defineCommand<{
  key: string;
  override?: DimOverride;
  label?: string;
}>({
  id: "dim.override",
  label: (a) => a.label ?? (a.override?.deleted ? "Delete dimension" : "Move dimension"),
  apply(draft, args) {
    if (args.override) draft.dimensions.overrides[args.key] = structuredClone(args.override);
    else delete draft.dimensions.overrides[args.key];
    return undefined;
  },
});

/**
 * Restore auto dimensions: drop the overrides whose keys mention any of `match` (part or
 * definition IDs, or a view name); with none, every override [DIM-08].
 */
export const restoreDims = defineCommand<{ match: string[] }>({
  id: "dim.restore",
  label: () => "Restore auto dimensions",
  apply(draft, args) {
    const keys = Object.keys(draft.dimensions.overrides);
    const gone = keys.filter(
      (k) => !args.match.length || args.match.some((m) => k.split(/[:|]/).includes(m)),
    );
    if (!gone.length) return { error: "No dimensions were moved or deleted." };
    for (const k of gone) delete draft.dimensions.overrides[k];
    return undefined;
  },
});
