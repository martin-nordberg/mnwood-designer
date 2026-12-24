/**
 * Cutting diagrams (design §14.3) [OUT-10]: the cut list laid out on the stock inventory.
 *
 * - Solid wood is grouped by species and nominal thickness and laid out at its rough size (the
 *   rough lumber list). A board with no width given is packed by first-fit decreasing on length,
 *   a piece to a board's width; a board with a width gets guillotine 2-D packing. Wood is never
 *   turned against the grain.
 * - Sheet goods are grouped by material and thickness and laid out at their finished size, by
 *   guillotine packing, rips first (or crosscuts first). A part turns only when the material
 *   (MDF, melamine) or the part has no grain.
 * - Every cut takes the kerf. What doesn't fit goes on the "extra stock needed" list, packed
 *   onto the group's largest stock (or a standard board or sheet) to say how many more to buy.
 *
 * Guillotine packing is best-area fit: each piece goes in the smallest free rectangle it fits,
 * and the leftover is split along its shorter side (boards) or by the sheet setting.
 */

import { materialInfo, sheetMaterial, species } from "../data/index.ts";
import { formatForSettings } from "../model/format.ts";
import type { Model, StockInventory, Units } from "../model/types.ts";
import { cutList } from "./cutlist.ts";
import { roughList } from "./roughlist.ts";

/** One piece to cut; x along the stock's length, y across it. */
export interface Piece {
  label: string;
  name: string;
  length: number;
  width: number;
  /** May turn 90° (no grain to follow). */
  turnable: boolean;
}

export interface Placed extends Piece {
  x: number;
  y: number;
  /** Turned 90°: its length runs across the stock. */
  turned: boolean;
}

export interface Layout {
  kind: "board" | "sheet";
  /** "Cherry 4/4", "Baltic birch plywood 3/4″". */
  group: string;
  length: number;
  /** A board with no width given: as wide as its widest piece. */
  width: number;
  widthGiven: boolean;
  thickness: number;
  pieces: Placed[];
  /** Area of the pieces over the area of the stock. */
  yieldFraction: number;
}

export interface Shortfall {
  kind: "board" | "sheet";
  group: string;
  /** The species or sheet material's catalog ID. */
  material: string;
  thickness: number;
  pieces: { label: string; name: string; qty: number; length: number; width: number }[];
  /** More stock to buy: count × length × width (the group's largest stock, or a standard one). */
  buy: { count: number; length: number; width: number; widthGiven: boolean };
}

export interface CuttingResult {
  layouts: Layout[];
  short: Shortfall[];
  kerf: number;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Bin {
  length: number;
  width: number;
  free: Rect[];
  placed: Placed[];
}

const EPS = 1e-9;

/** Standard stock to suggest when the inventory has none for a group. */
export function standardStock(kind: "board" | "sheet", units: Units) {
  if (kind === "sheet")
    return units === "in" ? { length: 96, width: 48 } : { length: 2440, width: 1220 };
  return units === "in" ? { length: 96, width: 8 } : { length: 2400, width: 200 };
}

/**
 * Put `p` in the bin's best free rectangle, if it fits. `split` chooses the cut that frees
 * the leftover: "rip" keeps full-length strips, "crosscut" full-width ones, "short" splits
 * along the shorter leftover.
 */
function place(bin: Bin, p: Piece, kerf: number, split: "rip" | "crosscut" | "short"): boolean {
  let best: { i: number; turned: boolean; area: number } | undefined;
  bin.free.forEach((r, i) => {
    for (const turned of p.turnable ? [false, true] : [false]) {
      const w = turned ? p.width : p.length;
      const h = turned ? p.length : p.width;
      if (w > r.w + EPS || h > r.h + EPS) continue;
      const area = r.w * r.h;
      if (!best || area < best.area - EPS) best = { i, turned, area };
    }
  });
  if (!best) return false;
  const r = bin.free[best.i] as Rect;
  const w = best.turned ? p.width : p.length;
  const h = best.turned ? p.length : p.width;
  // The kerf beside and above the piece, where there's room for it.
  const wk = Math.min(r.w, w + kerf);
  const hk = Math.min(r.h, h + kerf);
  const leftW = r.w - wk;
  const leftH = r.h - hk;
  const horizontal = split === "rip" ? true : split === "crosscut" ? false : leftW < leftH;
  const next: Rect[] = horizontal
    ? [
        { x: r.x + wk, y: r.y, w: leftW, h: hk },
        { x: r.x, y: r.y + hk, w: r.w, h: leftH },
      ]
    : [
        { x: r.x + wk, y: r.y, w: leftW, h: r.h },
        { x: r.x, y: r.y + hk, w: wk, h: leftH },
      ];
  bin.free.splice(best.i, 1, ...next.filter((n) => n.w > EPS && n.h > EPS));
  bin.placed.push({ ...p, x: r.x, y: r.y, turned: best.turned });
  return true;
}

interface StockItem {
  length: number;
  width?: number;
  count: number;
}

/**
 * Pack pieces on the stock, in the order given (largest pieces first). Returns the bins used
 * and the pieces left over.
 */
function pack(
  pieces: Piece[],
  stock: StockItem[],
  kerf: number,
  split: "rip" | "crosscut" | "short",
): { bins: (Bin & { widthGiven: boolean })[]; left: Piece[] } {
  const sorted = [...pieces].sort(
    (a, b) => b.length * b.width - a.length * a.width || b.length - a.length,
  );
  const remaining = stock.map((s) => s.count);
  const bins: (Bin & { widthGiven: boolean })[] = [];
  const left: Piece[] = [];
  // Narrow boards (no width): a piece to a board's width, so first-fit decreasing on length.
  const oneD = stock.length > 0 && stock.every((s) => s.width === undefined);
  const order = oneD ? [...sorted].sort((a, b) => b.length - a.length) : sorted;
  // A board of unknown width is one lane along its length.
  const oneLane = (b: Bin & { widthGiven: boolean }) => {
    if (!b.widthGiven) b.free = b.free.filter((r) => r.y < EPS);
  };
  for (const p of order) {
    const into = bins.find((b) => place(b, p, kerf, split));
    if (into) {
      oneLane(into);
      continue;
    }
    // Open the first stock the piece fits on.
    const i = stock.findIndex((s, k) => {
      if ((remaining[k] ?? 0) <= 0) return false;
      const w = s.width ?? Number.POSITIVE_INFINITY;
      return (
        (p.length <= s.length + EPS && p.width <= w + EPS) ||
        (p.turnable && p.width <= s.length + EPS && p.length <= w + EPS)
      );
    });
    const s = stock[i];
    if (!s) {
      left.push(p);
      continue;
    }
    remaining[i] = (remaining[i] ?? 0) - 1;
    const width = s.width ?? 1e9;
    const bin = {
      length: s.length,
      width,
      widthGiven: s.width !== undefined,
      free: [{ x: 0, y: 0, w: s.length, h: width }],
      placed: [],
    };
    bins.push(bin);
    place(bin, p, kerf, split);
    oneLane(bin);
  }
  // A board with no width given is drawn as wide as its widest piece.
  for (const b of bins) if (!b.widthGiven) b.width = Math.max(...b.placed.map((q) => q.width));
  return { bins, left };
}

function shortfall(
  kind: "board" | "sheet",
  material: string,
  group: string,
  thickness: number,
  left: Piece[],
  stock: StockItem[],
  kerf: number,
  split: "rip" | "crosscut" | "short",
  units: Units,
): Shortfall {
  const counts = new Map<string, Shortfall["pieces"][number]>();
  for (const p of left) {
    const key = `${p.label}|${p.length}|${p.width}`;
    const c = counts.get(key) ?? {
      label: p.label,
      name: p.name,
      qty: 0,
      length: p.length,
      width: p.width,
    };
    c.qty++;
    counts.set(key, c);
  }
  // The group's largest stock, else a standard size; long enough for the longest piece.
  const biggest = [...stock].sort(
    (a, b) => b.length * (b.width ?? 1) - a.length * (a.width ?? 1),
  )[0];
  const std = standardStock(kind, units);
  const widthGiven = kind === "sheet" || biggest?.width !== undefined || !biggest;
  let length = biggest?.length ?? std.length;
  let width = biggest ? (biggest.width ?? Math.max(...left.map((p) => p.width))) : std.width;
  for (const p of left) {
    length = Math.max(length, p.turnable ? Math.min(p.length, p.width) : p.length);
    width = Math.max(width, p.turnable ? Math.min(p.length, p.width) : p.width);
  }
  const virtual = pack(
    left,
    [{ length, width: widthGiven ? width : undefined, count: left.length }],
    kerf,
    split,
  );
  return {
    kind,
    group,
    material,
    thickness,
    pieces: [...counts.values()].sort((a, b) =>
      a.label.localeCompare(b.label, undefined, { numeric: true }),
    ),
    buy: { count: virtual.bins.length, length, width, widthGiven },
  };
}

const area = (ps: readonly { length: number; width: number }[]) =>
  ps.reduce((n, p) => n + p.length * p.width, 0);

export function cuttingDiagrams(model: Model): CuttingResult {
  const { settings } = model;
  const stock: StockInventory = model.stock;
  const kerf = stock.kerf;
  const layouts: Layout[] = [];
  const short: Shortfall[] = [];
  const same = (a: number, b: number) => Math.abs(a - b) < (settings.units === "in" ? 1e-3 : 0.05);

  // Solid wood, at rough size, by species and nominal thickness.
  const woodGroups = new Map<
    string,
    { speciesId: string; name: string; thickness: number; pieces: Piece[] }
  >();
  for (const r of roughList(model).rows) {
    const key = `${r.speciesId}|${r.thickness}`;
    const g = woodGroups.get(key) ?? {
      speciesId: r.speciesId,
      name: `${species(r.speciesId)?.name ?? r.species} ${r.nominal}`,
      thickness: r.thickness,
      pieces: [],
    };
    for (let i = 0; i < r.qty; i++)
      g.pieces.push({
        label: r.label,
        name: r.name,
        length: r.length,
        width: r.width,
        turnable: false,
      });
    woodGroups.set(key, g);
  }
  for (const g of woodGroups.values()) {
    const items = stock.boards.filter(
      (b) => b.species === g.speciesId && same(b.thickness, g.thickness),
    );
    const { bins, left } = pack(g.pieces, items, kerf, "short");
    for (const b of bins) layouts.push(layout("board", g.name, g.thickness, b));
    if (left.length)
      short.push(
        shortfall(
          "board",
          g.speciesId,
          g.name,
          g.thickness,
          left,
          items,
          kerf,
          "short",
          settings.units,
        ),
      );
  }

  // Sheet goods, at finished size, by material and thickness.
  const sheetGroups = new Map<
    string,
    { material: string; name: string; thickness: number; pieces: Piece[] }
  >();
  for (const r of cutList(model)) {
    if (r.kind === "derived") continue;
    const def = model.definitions[model.instances[r.insts[0] ?? ""]?.defId ?? ""];
    if (def?.material.kind !== "sheet") continue;
    const key = `${def.material.id}|${r.thickness}`;
    const g = sheetGroups.get(key) ?? {
      material: def.material.id,
      name: `${materialInfo(def.material).name} ${formatForSettings(r.thickness, settings, { withUnit: true })}`,
      thickness: r.thickness,
      pieces: [],
    };
    const turnable = !sheetMaterial(def.material.id)?.grain || def.grain === "none";
    // Along the sheet's grain: a part whose grain runs across its width lies turned.
    const across = def.grain === "W";
    for (let i = 0; i < r.qty; i++)
      g.pieces.push({
        label: r.label,
        name: r.name,
        length: across ? r.width : r.length,
        width: across ? r.length : r.width,
        turnable,
      });
    sheetGroups.set(key, g);
  }
  const split = stock.sheetCuts ?? "rip";
  for (const g of sheetGroups.values()) {
    const items = stock.sheets.filter(
      (s) => s.material === g.material && same(s.thickness, g.thickness),
    );
    const { bins, left } = pack(g.pieces, items, kerf, split);
    for (const b of bins) layouts.push(layout("sheet", g.name, g.thickness, b));
    if (left.length)
      short.push(
        shortfall(
          "sheet",
          g.material,
          g.name,
          g.thickness,
          left,
          items,
          kerf,
          split,
          settings.units,
        ),
      );
  }
  return { layouts, short, kerf };
}

function layout(
  kind: "board" | "sheet",
  group: string,
  thickness: number,
  b: Bin & { widthGiven: boolean },
): Layout {
  return {
    kind,
    group,
    length: b.length,
    width: b.width,
    widthGiven: b.widthGiven,
    thickness,
    pieces: b.placed,
    yieldFraction: area(b.placed) / (b.length * b.width),
  };
}

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);

/**
 * One board or sheet as SVG, `scale` px per model unit: the stock outline, each piece with its
 * label and size, and a caption.
 */
export function layoutSvg(
  l: Layout,
  fmt: (v: number) => string,
  scale: number,
  title?: string,
): string {
  const pad = 8;
  const cap = 18;
  const w = l.length * scale;
  const h = l.width * scale;
  const parts = l.pieces
    .map((p) => {
      const pw = (p.turned ? p.width : p.length) * scale;
      const ph = (p.turned ? p.length : p.width) * scale;
      const x = pad + p.x * scale;
      const y = pad + cap + p.y * scale;
      const size = `${fmt(p.length)} × ${fmt(p.width)}`;
      const big = Math.min(pw, ph) > 22;
      const text = big
        ? `<text x="${x + pw / 2}" y="${y + ph / 2 - 2}" class="cd-label">${esc(p.label)}</text>` +
          (pw > 70
            ? `<text x="${x + pw / 2}" y="${y + ph / 2 + 11}" class="cd-size">${esc(size)}</text>`
            : "")
        : `<text x="${x + pw / 2}" y="${y + ph / 2 + 4}" class="cd-size">${esc(p.label)}</text>`;
      return `<g data-label="${esc(p.label)}"><title>${esc(`${p.label} ${p.name}: ${size}`)}</title><rect x="${x}" y="${y}" width="${pw}" height="${ph}" class="cd-piece"/>${text}</g>`;
    })
    .join("");
  const caption = `${l.group}: ${fmt(l.length)}${l.widthGiven ? ` × ${fmt(l.width)}` : ""} · ${Math.round(l.yieldFraction * 100)}% used`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w + 2 * pad}" height="${h + 2 * pad + cap}" viewBox="0 0 ${w + 2 * pad} ${h + 2 * pad + cap}" role="img" aria-label="${esc(title ?? caption)}">` +
    `<style>.cd-stock{fill:#f3e7cf;stroke:#6b5a3e;stroke-width:1}.cd-open{stroke-dasharray:4 3}.cd-piece{fill:#d9b98a;stroke:#3a2e1c;stroke-width:1}.cd-label{font:600 12px system-ui,sans-serif;text-anchor:middle;fill:#1d160c}.cd-size{font:10px system-ui,sans-serif;text-anchor:middle;fill:#1d160c}.cd-cap{font:12px system-ui,sans-serif;fill:#222}</style>` +
    `<text x="${pad}" y="${pad + 11}" class="cd-cap">${esc(caption)}</text>` +
    `<rect x="${pad}" y="${pad + cap}" width="${w}" height="${h}" class="cd-stock${l.widthGiven ? "" : " cd-open"}"/>` +
    parts +
    `</svg>`
  );
}

/** Every board and sheet in one SVG file, stacked, at a common scale. */
export function cuttingSvg(
  r: CuttingResult,
  fmt: (v: number) => string,
  scale: number,
  title: string,
): string {
  const svgs = r.layouts.map((l) => layoutSvg(l, fmt, scale));
  let y = 30;
  let width = 300;
  const body = svgs
    .map((s) => {
      const m = /width="([\d.]+)" height="([\d.]+)"/.exec(s);
      const w = Number(m?.[1] ?? 0);
      const h = Number(m?.[2] ?? 0);
      const out = s.replace("<svg ", `<svg x="0" y="${y}" `);
      y += h + 10;
      width = Math.max(width, w);
      return out;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${y}" viewBox="0 0 ${width} ${y}"><text x="8" y="20" style="font:600 14px system-ui,sans-serif">${esc(title)}</text>${body}</svg>`;
}

/** The inventory with the extra stock the result calls for added ("Add what's needed"). */
export function withNeededStock(stock: StockInventory, result: CuttingResult): StockInventory {
  const next = structuredClone(stock);
  for (const s of result.short) {
    if (s.kind === "sheet")
      next.sheets.push({
        material: s.material,
        thickness: s.thickness,
        length: s.buy.length,
        width: s.buy.width,
        count: s.buy.count,
      });
    else
      next.boards.push({
        species: s.material,
        thickness: s.thickness,
        length: s.buy.length,
        ...(s.buy.widthGiven ? { width: s.buy.width } : {}),
        count: s.buy.count,
      });
  }
  return next;
}
