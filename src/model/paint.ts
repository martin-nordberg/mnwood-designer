/**
 * Paint [MAT-07, MAT-08, MAT-13]: palettes of named colors, the colors a model uses (copied into
 * the file so it renders the same anywhere), and the palette file format for import and export.
 */

import * as v from "valibot";
import { materialInfo } from "../data/index.ts";
import type { ColorId, Model, PaintColor, PartDefinition } from "./types.ts";

export interface PaletteColor {
  number: string;
  name: string;
  hex: string;
}

export interface Palette {
  id: string;
  name: string;
  colors: PaletteColor[];
  /** Shipped with the app: not editable, but can be hidden. */
  builtIn?: boolean;
  /** Hex values are approximations of the real paint [MAT-14]. */
  approximate?: boolean;
}

/** A small built-in palette of generic colors. */
export const BASIC_PALETTE: Palette = {
  id: "basic",
  name: "Basic colors",
  builtIn: true,
  colors: [
    { number: "", name: "White", hex: "#f4f2ec" },
    { number: "", name: "Cream", hex: "#ece3c8" },
    { number: "", name: "Light gray", hex: "#c9c8c3" },
    { number: "", name: "Charcoal", hex: "#3c3d3f" },
    { number: "", name: "Black", hex: "#1d1d1f" },
    { number: "", name: "Barn red", hex: "#7c2a24" },
    { number: "", name: "Brick", hex: "#a0482f" },
    { number: "", name: "Mustard", hex: "#c99a2e" },
    { number: "", name: "Sage", hex: "#9aa58a" },
    { number: "", name: "Forest green", hex: "#2f4a35" },
    { number: "", name: "Robin's egg", hex: "#9fc7c6" },
    { number: "", name: "Slate blue", hex: "#4e6273" },
    { number: "", name: "Navy", hex: "#22304a" },
  ],
};

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** A stable id for a palette color: the same color from the same palette gets the same id. */
export function colorId(palette: string, c: PaletteColor): ColorId {
  if (!palette) return `custom-${c.hex.slice(1).toLowerCase()}`;
  return `${slug(palette).slice(0, 30)}-${slug(c.number || c.name || c.hex).slice(0, 30)}`;
}

/** The model's copy of a palette color [MAT-13]. */
export function paintColor(palette: string, c: PaletteColor): PaintColor {
  return {
    id: colorId(palette, c),
    palette,
    number: c.number,
    name: c.name,
    hex: c.hex.toLowerCase(),
  };
}

/** A free color from the picker: no palette. */
export function customColor(hex: string): PaintColor {
  return paintColor("", { number: "", name: hex.toLowerCase(), hex });
}

/** "SW 7008 Alabaster", "Sage", or the hex of a free color. */
export function colorLabel(c: Pick<PaintColor, "number" | "name" | "hex">): string {
  return [c.number, c.name].filter(Boolean).join(" ") || c.hex;
}

/** The color a part is drawn in: its paint, else its material's color [MAT-05, MAT-07]. */
export function displayColor(model: Model, def: PartDefinition): string {
  if (def.finish.kind === "paint") {
    const c = model.colors[def.finish.colorId];
    if (c) return c.hex;
  }
  return materialInfo(def.material).color;
}

/** Colors that no part uses any more. */
export function unusedColors(model: Model): ColorId[] {
  const used = new Set<string>();
  for (const d of Object.values(model.definitions))
    if (d.finish.kind === "paint") used.add(d.finish.colorId);
  return Object.keys(model.colors).filter((id) => !used.has(id));
}

// ---- Palette files ---------------------------------------------------------------------------

export const PALETTE_FORMAT = "emmenwood-palettes";

const hex = v.pipe(v.string(), v.hexColor());
const fileSchema = v.object({
  format: v.literal(PALETTE_FORMAT),
  version: v.literal(1),
  palettes: v.array(
    v.object({
      name: v.pipe(v.string(), v.minLength(1), v.maxLength(100)),
      approximate: v.optional(v.boolean()),
      colors: v.array(
        v.object({
          number: v.optional(v.string(), ""),
          name: v.optional(v.string(), ""),
          hex,
        }),
      ),
    }),
  ),
});

/** The JSON for a palette file. */
export function paletteFile(palettes: readonly Palette[]): string {
  return JSON.stringify(
    {
      format: PALETTE_FORMAT,
      version: 1,
      palettes: palettes.map((p) => ({
        name: p.name,
        ...(p.approximate ? { approximate: true } : {}),
        colors: p.colors.map((c) => ({ number: c.number, name: c.name, hex: c.hex })),
      })),
    },
    null,
    2,
  );
}

export type PaletteImport =
  { ok: true; palettes: Omit<Palette, "id">[] } | { ok: false; message: string };

export function parsePaletteFile(text: string): PaletteImport {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, message: "This isn't a palette file: it isn't JSON." };
  }
  const r = v.safeParse(fileSchema, json);
  if (!r.success) {
    const where = v.getDotPath(r.issues[0]);
    return {
      ok: false,
      message: `This isn't a palette file${where ? ` (at ${where})` : ""}: ${r.issues[0].message}`,
    };
  }
  return {
    ok: true,
    palettes: r.output.palettes.map((p) => ({
      name: p.name,
      ...(p.approximate ? { approximate: true } : {}),
      colors: p.colors.map((c) => ({ number: c.number, name: c.name, hex: c.hex.toLowerCase() })),
    })),
  };
}

/** A name not already taken: "Kitchen", "Kitchen (2)", … */
export function uniqueName(name: string, taken: readonly string[]): string {
  if (!taken.includes(name)) return name;
  for (let i = 2; ; i++) if (!taken.includes(`${name} (${i})`)) return `${name} (${i})`;
}
