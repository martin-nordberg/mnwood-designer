/**
 * Procedural wood figure for texture mode [MAT-05]: a grayscale atlas of three square cells
 * stacked vertically — long grain, end grain, plywood edge — multiplied by the part's color in
 * the shader. Generated on demand per figure (not per species color), so stains and species
 * share them. Every cell tiles seamlessly: all variation is periodic in the cell.
 */

import type { MaterialRef } from "../model/types.ts";

export interface Figure {
  /** Growth rings across a long-grain tile (4″). */
  rings: number;
  /** Latewood darkness, 0–1. */
  contrast: number;
  /** Ring-porous woods (oak, ash) show pores in the latewood. */
  porous: boolean;
  /** How wavy the rings are. */
  wave: number;
}

const DEFAULT: Figure = { rings: 9, contrast: 0.22, porous: false, wave: 0.6 };

const FIGURES: Record<string, Partial<Figure>> = {
  "red-oak": { rings: 8, contrast: 0.35, porous: true, wave: 0.9 },
  "white-oak": { rings: 10, contrast: 0.3, porous: true, wave: 0.8 },
  ash: { rings: 7, contrast: 0.35, porous: true, wave: 0.9 },
  hickory: { rings: 9, contrast: 0.3, porous: true },
  "hard-maple": { rings: 12, contrast: 0.1, wave: 0.4 },
  "soft-maple": { rings: 12, contrast: 0.12, wave: 0.4 },
  birch: { rings: 12, contrast: 0.12, wave: 0.5 },
  basswood: { rings: 10, contrast: 0.08, wave: 0.3 },
  poplar: { rings: 8, contrast: 0.12, wave: 0.5 },
  cherry: { rings: 11, contrast: 0.18, wave: 0.6 },
  walnut: { rings: 9, contrast: 0.25, wave: 0.8 },
  "white-pine": { rings: 6, contrast: 0.32, wave: 0.7 },
  "southern-yellow-pine": { rings: 5, contrast: 0.45, wave: 0.8 },
  "douglas-fir": { rings: 7, contrast: 0.42, wave: 0.6 },
  "western-red-cedar": { rings: 8, contrast: 0.3 },
  mahogany: { rings: 10, contrast: 0.15, wave: 0.5 },
  sapele: { rings: 14, contrast: 0.2, wave: 0.3 },
  "baltic-birch": { rings: 12, contrast: 0.12, wave: 0.5 },
};

/** The figure for a material, or undefined for materials drawn flat (MDF, glass, metal). */
export function figureFor(m: MaterialRef, hasGrain: boolean): Figure | undefined {
  if (!hasGrain) return undefined;
  return { ...DEFAULT, ...(FIGURES[m.id] ?? {}) };
}

export const figureKey = (f: Figure) => `${f.rings}|${f.contrast}|${f.porous}|${f.wave}`;

/** A small periodic hash: repeatable noise from integer lattice coordinates. */
function hash(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Periodic value noise on an n × n lattice, sampled at (x, y) in [0, 1). */
function noise(x: number, y: number, n: number): number {
  const fx = x * n;
  const fy = y * n;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = fx - ix;
  const ty = fy - iy;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const h = (i: number, j: number) => hash(((i % n) + n) % n, ((j % n) + n) % n);
  const a = h(ix, iy) + (h(ix + 1, iy) - h(ix, iy)) * sx;
  const b = h(ix, iy + 1) + (h(ix + 1, iy + 1) - h(ix, iy + 1)) * sx;
  return a + (b - a) * sy;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const TAU = Math.PI * 2;

/** Brightness of the long-grain cell at (x along the grain, y across), both in [0, 1). */
function longGrain(f: Figure, x: number, y: number): number {
  const warp =
    f.wave *
    (0.35 * Math.sin(TAU * (x + 0.3 * Math.sin(TAU * y))) +
      0.25 * Math.sin(TAU * (2 * x + y)) +
      0.4 * (noise(x, y, 4) - 0.5));
  const ring = (y * f.rings + warp) % 1;
  const r = ring < 0 ? ring + 1 : ring;
  const late = smooth(0.62, 0.8, r) * (1 - smooth(0.9, 1, r));
  let v = 1 - f.contrast * late;
  if (f.porous && late > 0.3 && hash(Math.floor(x * 220), Math.floor(y * 380)) > 0.82)
    v -= 0.12 * f.contrast * 3;
  // Fine streaks along the grain.
  v -= 0.06 * (noise(x * 2, y, 64) - 0.5) + 0.04 * (noise(x, y, 16) - 0.5);
  return v;
}

/** End grain: arcs of rings around a pith below the tile, pores on ring-porous woods. */
function endGrain(f: Figure, x: number, y: number): number {
  // Periodic in x by mirroring the distance around the tile's middle.
  const dx = 0.5 - Math.abs((((x % 1) + 1) % 1) - 0.5);
  const d = Math.hypot(dx - 0.5, y + 1.6) * f.rings * 1.4;
  const r = (d + 0.3 * (noise(x, y, 6) - 0.5)) % 1;
  const late = smooth(0.6, 0.78, r) * (1 - smooth(0.88, 1, r));
  let v = 0.95 - f.contrast * 1.2 * late;
  if (f.porous && hash(Math.floor(x * 260), Math.floor(y * 260)) > 0.9) v -= 0.15;
  v -= 0.08 * (noise(x, y, 48) - 0.5);
  return v;
}

/** Plywood edge: plies alternating long and end grain, with thin glue lines. */
function plyEdge(x: number, y: number, plies: number): number {
  const p = y * plies;
  const i = Math.floor(p);
  const t = p - i;
  const glue = t < 0.06 || t > 0.94 ? 0.6 : 1;
  const base = i % 2 === 0 ? 1 : 0.86;
  return base * glue - 0.05 * (noise(x, y, 32) - 0.5);
}

/**
 * The atlas pixels (RGBA, `size` wide and 3 × `size` tall): long grain, end grain, ply edge.
 * Values average about 0.85; the material's color is raised to match.
 */
export function figurePixels(f: Figure, size: number, pliesPerTile: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(size * size * 3 * 4);
  for (let cell = 0; cell < 3; cell++)
    for (let j = 0; j < size; j++)
      for (let i = 0; i < size; i++) {
        const x = (i + 0.5) / size;
        // A DataTexture isn't flipped: row 0 is v = 0, so cell 0 is v ∈ [0, 1/3).
        const y = (j + 0.5) / size;
        const v =
          cell === 0
            ? longGrain(f, x, y)
            : cell === 1
              ? endGrain(f, x, y)
              : plyEdge(x, y, pliesPerTile);
        const g = Math.round(Math.min(1, Math.max(0, v * 0.88)) * 255);
        const row = cell * size + j;
        const o = (row * size + i) * 4;
        out[o] = g;
        out[o + 1] = g;
        out[o + 2] = g;
        out[o + 3] = 255;
      }
  return out;
}

/** The figure texture's mean brightness, for raising the part's color to match. */
export const FIGURE_MEAN = 0.85;
