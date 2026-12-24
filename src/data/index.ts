/**
 * Built-in data (design §16) [MAT-01..06, SEL-02, SEL-03, JOIN-08, OUT-12]: species, sheet
 * goods, non-wood materials, stock lists and the tool inventory. Maintained in the code [MAT-06].
 */

import type { MaterialRef, Units } from "../model/types.ts";
import nonwoodJson from "./nonwood.json";
import sheetJson from "./sheet-materials.json";
import speciesJson from "./species.json";
import stockJson from "./stock.json";
import toolsJson from "./tools.json";

export interface Species {
  id: string;
  name: string;
  group: "hardwood" | "softwood";
  color: string;
  /** kg/m³ at 12% moisture content. */
  density: number;
  janka: number;
  /** Dimensional change per 1% MC change. */
  coefficients: { radial: number; tangential: number };
  /** One of the five Phase 1 core species [MAT-01]. */
  core?: boolean;
  /** Commonly sold quartersawn [MAT-02]. */
  quartersawn?: boolean;
}

export interface SheetMaterial {
  id: string;
  name: string;
  color: string;
  edgeColor: string;
  density: number;
  /** Has a face-grain direction (plywood); MDF, melamine and hardboard don't. */
  grain: boolean;
  plies: boolean;
  thicknesses: Record<Units, { label: string; value: number }[]>;
}

export interface NonWood {
  id: string;
  name: string;
  color: string;
  density: number;
  opacity: number;
}

export const SPECIES: readonly Species[] = speciesJson.species as Species[];
export const SHEET_MATERIALS: readonly SheetMaterial[] = sheetJson.materials as SheetMaterial[];
export const NONWOOD: readonly NonWood[] = nonwoodJson.materials;

const byId = <T extends { id: string }>(list: readonly T[]) => new Map(list.map((x) => [x.id, x]));
const speciesMap = byId(SPECIES);
const sheetMap = byId(SHEET_MATERIALS);
const nonwoodMap = byId(NONWOOD);

export const species = (id: string) => speciesMap.get(id);
export const sheetMaterial = (id: string) => sheetMap.get(id);
export const nonwood = (id: string) => nonwoodMap.get(id);

/** What the renderer, cut list and weight need to know about any material. */
export interface MaterialInfo {
  name: string;
  color: string;
  /** kg/m³. */
  density: number;
  kind: MaterialRef["kind"];
  /** Wood movement and grain direction apply. */
  hasGrain: boolean;
  /** Plywood: its edges show the plies in texture mode. */
  plies?: boolean;
  opacity: number;
}

const UNKNOWN: MaterialInfo = {
  name: "Unknown material",
  color: "#b0a08a",
  density: 600,
  kind: "species",
  hasGrain: true,
  opacity: 1,
};

export function materialInfo(ref: MaterialRef): MaterialInfo {
  switch (ref.kind) {
    case "species": {
      const s = species(ref.id);
      if (!s) return UNKNOWN;
      return {
        name: ref.quartersawn ? `${s.name}, quartersawn` : s.name,
        color: s.color,
        density: s.density,
        kind: "species",
        hasGrain: true,
        opacity: 1,
      };
    }
    case "sheet": {
      const m = sheetMaterial(ref.id);
      if (!m) return { ...UNKNOWN, kind: "sheet" };
      return {
        name: m.name,
        color: m.color,
        density: m.density,
        kind: "sheet",
        hasGrain: m.grain,
        plies: m.plies,
        opacity: 1,
      };
    }
    case "nonwood": {
      const n = nonwood(ref.id);
      if (!n) return { ...UNKNOWN, kind: "nonwood", hasGrain: false };
      return {
        name: n.name,
        color: n.color,
        density: n.density,
        kind: "nonwood",
        hasGrain: false,
        opacity: n.opacity,
      };
    }
  }
}

// ---- Stock lists ----------------------------------------------------------------------------

export function boardThicknesses(units: Units): readonly number[] {
  return stockJson.boardThickness[units];
}
export function cylinderDiameters(units: Units): readonly number[] {
  return stockJson.cylinderDiameter[units];
}
export function solidThicknesses(units: Units): readonly number[] {
  return stockJson.solidThickness[units];
}
export function sheetThicknesses(
  materialId: string,
  units: Units,
): readonly { label: string; value: number }[] {
  return sheetMaterial(materialId)?.thicknesses[units] ?? [];
}
export const NOMINAL_THICKNESSES = stockJson.nominalThickness;

/**
 * R-5: the smallest nominal thickness that is at least finished + allowance. Undefined when the
 * part is thicker than any nominal size.
 */
export function nominalThickness(
  finished: number,
  allowance: number,
  units: Units,
  list: readonly number[] = NOMINAL_THICKNESSES.map((n) => n[units]),
): { value: number; label: string } | undefined {
  const need = finished + allowance - (units === "in" ? 1e-9 : 1e-6);
  const value = [...list].sort((a, b) => a - b).find((n) => n >= need);
  if (value === undefined) return undefined;
  const label = NOMINAL_THICKNESSES.find((n) => Math.abs(n[units] - value) < 1e-9)?.label;
  return { value, label: label ?? String(value) };
}

// ---- Tools [JOIN-08] --------------------------------------------------------------------------

export type ToolCategory =
  | "chisels"
  | "mortiseChisels"
  | "straightBits"
  | "dadoWidths"
  | "roundover"
  | "chamfer"
  | "cove"
  | "ogee"
  | "bead"
  | "dowels"
  | "looseTenonThickness"
  | "looseTenonLength";

/** Domino-style tenon sizes are metric; inch models get the same tenons in inches. */
const fromMm = (mm: number, units: Units) => (units === "mm" ? mm : mm / 25.4);
const uniqueSorted = (xs: number[]) => [...new Set(xs)].sort((a, b) => a - b);

export function toolSizes(category: ToolCategory, units: Units): number[] {
  switch (category) {
    case "chisels":
    case "mortiseChisels":
    case "straightBits":
      return [...toolsJson[category][units]];
    case "dadoWidths": {
      const r = toolsJson.dadoWidths[units];
      const out: number[] = [];
      for (let x = r.min; x <= r.max + r.step / 2; x += r.step)
        out.push(Math.round(x / r.step) * r.step);
      return out;
    }
    case "roundover":
    case "chamfer":
    case "cove":
    case "ogee":
    case "bead":
      return [...toolsJson.routerProfiles[category][units]];
    case "dowels":
      return toolsJson.dowels[units].map((d) => d.diameter);
    case "looseTenonThickness":
      return uniqueSorted(toolsJson.floatingTenons.sizes.map((s) => fromMm(s.thickness, units)));
    case "looseTenonLength":
      return uniqueSorted(toolsJson.floatingTenons.sizes.map((s) => fromMm(s.length, units)));
  }
}

/** The Domino-style presets for a tenon thickness, in the model's units. */
export function looseTenonPresets(
  thickness: number,
  units: Units,
): { thickness: number; width: number; length: number }[] {
  const tol = units === "in" ? 0.001 : 0.01;
  return toolsJson.floatingTenons.sizes
    .map((s) => ({
      thickness: fromMm(s.thickness, units),
      width: fromMm(s.width, units),
      length: fromMm(s.length, units),
    }))
    .filter((s) => Math.abs(s.thickness - thickness) <= tol)
    .sort((a, b) => a.length - b.length);
}

/** Dowel diameters with their stock lengths. */
export function toolsFor(
  _category: "dowels",
  units: Units,
): readonly { diameter: number; lengths: number[] }[] {
  return toolsJson.dowels[units];
}

export const BISCUITS = toolsJson.biscuits;
export const FLOATING_TENONS = toolsJson.floatingTenons.sizes;

/**
 * Snap to the nearest tool size [JOIN-08]. `matched` is false when the value is more than the
 * model tolerance from every size (a typed value that isn't a tool size; kept and marked).
 */
export function nearestTool(
  category: ToolCategory,
  value: number,
  units: Units,
): { size: number; matched: boolean } {
  const sizes = toolSizes(category, units);
  let best = sizes[0] ?? value;
  for (const s of sizes) if (Math.abs(s - value) < Math.abs(best - value)) best = s;
  const tolerance = units === "in" ? 0.001 : 0.01;
  return { size: best, matched: Math.abs(best - value) <= tolerance };
}

/** The largest tool size not exceeding `value` (rule-of-thumb defaults round down to a tool). */
export function toolAtMost(
  category: ToolCategory,
  value: number,
  units: Units,
): number | undefined {
  const fits = toolSizes(category, units).filter((s) => s <= value + 1e-9);
  return fits.length ? Math.max(...fits) : undefined;
}

/** Ease-edge sizes offered [SHAPE-11]. */
export const EASE_SIZES: Record<Units, number[]> = {
  in: [1 / 64, 1 / 32, 1 / 16, 1 / 8],
  mm: [0.5, 1, 1.5, 2, 3],
};
