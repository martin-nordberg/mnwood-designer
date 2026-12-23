/**
 * Built-in palettes loaded on demand [MAT-14]. The Sherwin-Williams palette is its own lazily
 * loaded chunk; building with VITE_INCLUDE_SW=false leaves it out entirely (the condition folds
 * to false and the import is dropped). Users can also hide it in the palette manager.
 */

import type { Palette } from "../../model/paint.ts";

export const SW_PALETTE_ID = "sherwin-williams";

export const includeSherwinWilliams = import.meta.env.VITE_INCLUDE_SW !== "false";

export async function loadSherwinWilliams(): Promise<Palette | undefined> {
  if (import.meta.env.VITE_INCLUDE_SW === "false") return undefined;
  const data = (await import("./sherwin-williams.json")).default;
  return {
    id: SW_PALETTE_ID,
    name: data.name,
    builtIn: true,
    approximate: true,
    colors: data.colors,
  };
}
