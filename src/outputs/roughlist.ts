/**
 * The rough lumber list, board feet and sheet goods (design §14.2) [OUT-12, OUT-13, PART-14].
 *
 * Solid-wood parts get a rough size: length + the length allowance, width + the width allowance
 * (a part's own allowances take precedence), and the nominal thickness: the smallest nominal
 * size that is at least the finished thickness + the thickness allowance (R-5), unless the part
 * names one. Glued-up panels list their boards; a cylinder is a square blank. Board feet are
 * nominal T × rough W × rough L / 144 (inches), totaled by species, with the waste factor.
 * Sheet goods are totaled by material and thickness, with a sheet-count estimate by area.
 */

import { materialInfo, nominalThickness } from "../data/index.ts";
import type { Model, Units } from "../model/types.ts";
import { type CutRow, csvField, cutList } from "./cutlist.ts";

export interface RoughRow {
  label: string;
  name: string;
  qty: number;
  species: string;
  /** The species' catalog ID (what the stock inventory names). */
  speciesId: string;
  /** Rough length and width, and the nominal thickness, in model units. */
  length: number;
  width: number;
  thickness: number;
  /** "4/4", "8/4" or "25 mm". */
  nominal: string;
  /** Board feet for all `qty` pieces. */
  boardFeet: number;
  /** m³ for all pieces (shown for metric models). */
  volume: number;
  note?: string;
}

export interface SpeciesTotal {
  species: string;
  nominal: string;
  boardFeet: number;
  /** With the waste factor. */
  withWaste: number;
  volume: number;
}

export interface SheetTotal {
  material: string;
  thickness: number;
  /** Total part area, in square feet (inch models) or m² (metric). */
  area: number;
  /** Full sheets (4 × 8 ft or 1220 × 2440 mm) needed by area, with the waste factor. */
  sheets: number;
  parts: number;
}

export interface RoughList {
  rows: RoughRow[];
  species: SpeciesTotal[];
  total: { boardFeet: number; withWaste: number; volume: number };
  sheets: SheetTotal[];
}

const MM = 25.4;
const toInch = (v: number, units: Units) => (units === "mm" ? v / MM : v);

/** "4/4" for 1″, "25 mm" for metric. */
export function nominalLabel(t: number, units: Units): string {
  if (units === "mm") return `${Math.round(t * 10) / 10} mm`;
  const q = Math.round(t * 4);
  return Math.abs(q / 4 - t) < 1e-6 ? `${q}/4` : `${Math.round(t * 1000) / 1000}″`;
}

/** R-5 with the model's settings; past the largest nominal, the finished + allowance. */
export function roughThickness(
  finished: number,
  settings: Pick<Model["settings"], "allowances" | "nominalThicknesses" | "units">,
): { thickness: number; fits: boolean } {
  const n = nominalThickness(
    finished,
    settings.allowances.thickness,
    settings.units,
    settings.nominalThicknesses,
  );
  return n
    ? { thickness: n.value, fits: true }
    : { thickness: finished + settings.allowances.thickness, fits: false };
}

/** Board feet of one piece; sizes in model units. */
export function boardFeet(t: number, w: number, l: number, units: Units): number {
  return (toInch(t, units) * toInch(w, units) * toInch(l, units)) / 144;
}

export function roughList(model: Model): RoughList {
  const { settings } = model;
  const units = settings.units;
  const rows: RoughRow[] = [];
  const sheetMap = new Map<string, SheetTotal>();
  const cut = cutList(model);
  const hasBoards = new Set(cut.filter((r) => r.kind === "board").map((r) => r.insts.join()));

  const defOf = (r: CutRow) => {
    const inst = model.instances[r.insts[0] ?? ""];
    return inst ? model.definitions[inst.defId] : undefined;
  };

  for (const r of cut) {
    if (r.kind === "derived") continue;
    const def = defOf(r);
    if (!def) continue;
    // A glued-up panel is bought as its boards.
    if (r.kind === "part" && hasBoards.has(r.insts.join())) continue;
    if (def.material.kind === "sheet") {
      const key = `${r.material}|${r.thickness}`;
      const s = sheetMap.get(key) ?? {
        material: r.material,
        thickness: r.thickness,
        area: 0,
        sheets: 0,
        parts: 0,
      };
      const a = r.length * r.width * r.qty;
      s.area += units === "mm" ? a / 1e6 : a / 144;
      s.parts += r.qty;
      sheetMap.set(key, s);
      continue;
    }
    if (def.material.kind !== "species") continue;
    const own = def.roughStock;
    const allowL = own?.allowance?.length ?? settings.allowances.length;
    const allowW = own?.allowance?.width ?? settings.allowances.width;
    // A cylinder is turned from a square blank.
    const finishedT = r.round ? r.width : r.thickness;
    const nominal = own?.nominal
      ? { thickness: own.nominal, fits: true }
      : roughThickness(finishedT, settings);
    const length = r.length + allowL;
    const width = r.width + allowW;
    const bf = boardFeet(nominal.thickness, width, length, units) * r.qty;
    const vol =
      (units === "mm"
        ? nominal.thickness * width * length
        : nominal.thickness * width * length * MM ** 3) / 1e9;
    rows.push({
      label: r.label,
      name: r.name,
      qty: r.qty,
      species: materialInfo(def.material).name,
      speciesId: def.material.id,
      length,
      width,
      thickness: nominal.thickness,
      nominal: nominalLabel(nominal.thickness, units),
      boardFeet: bf,
      volume: vol * r.qty,
      note: nominal.fits
        ? r.round || def.kind === "turned"
          ? "Square turning blank"
          : undefined
        : "Thicker than the largest nominal size: laminate or buy as a timber",
    });
  }

  const totals = new Map<string, SpeciesTotal>();
  for (const r of rows) {
    const key = `${r.species}|${r.nominal}`;
    const t = totals.get(key) ?? {
      species: r.species,
      nominal: r.nominal,
      boardFeet: 0,
      withWaste: 0,
      volume: 0,
    };
    t.boardFeet += r.boardFeet;
    t.volume += r.volume;
    t.withWaste = t.boardFeet * (1 + settings.wasteFactor);
    totals.set(key, t);
  }
  const species = [...totals.values()].sort(
    (a, b) =>
      a.species.localeCompare(b.species) ||
      a.nominal.localeCompare(b.nominal, undefined, { numeric: true }),
  );
  const sheetArea = units === "mm" ? 1.22 * 2.44 : 32;
  const sheets = [...sheetMap.values()]
    .map((s) => ({
      ...s,
      sheets: Math.max(1, Math.ceil((s.area * (1 + settings.wasteFactor)) / sheetArea - 1e-9)),
    }))
    .sort((a, b) => a.material.localeCompare(b.material) || b.thickness - a.thickness);
  const boardFeetTotal = rows.reduce((n, r) => n + r.boardFeet, 0);
  return {
    rows,
    species,
    total: {
      boardFeet: boardFeetTotal,
      withWaste: boardFeetTotal * (1 + settings.wasteFactor),
      volume: rows.reduce((n, r) => n + r.volume, 0),
    },
    sheets,
  };
}

/** The rough list as CSV (RFC 4180, UTF-8 with BOM), with species totals after the rows. */
export function roughListCsv(list: RoughList, fmt: (v: number) => string, units: Units): string {
  const dec = (v: number, p = 4) => String(Math.round(v * 10 ** p) / 10 ** p);
  const head = [
    "Label",
    "Name",
    "Qty",
    "Species",
    "Nominal",
    "Rough length",
    "Rough width",
    "Board feet",
  ];
  if (units === "mm") head.push("m³");
  head.push("Notes");
  const lines = list.rows.map((r) => {
    const cells: (string | number)[] = [
      r.label,
      r.name,
      r.qty,
      r.species,
      r.nominal,
      fmt(r.length),
      fmt(r.width),
      dec(r.boardFeet, 2),
    ];
    if (units === "mm") cells.push(dec(r.volume, 4));
    cells.push(r.note ?? "");
    return cells.map(csvField).join(",");
  });
  const totals = list.species.map((s) =>
    ["", `Total ${s.species} ${s.nominal}`, "", s.species, s.nominal, "", "", dec(s.withWaste, 2)]
      .map(csvField)
      .join(","),
  );
  return `\uFEFF${[head.join(","), ...lines, ...totals].join("\r\n")}\r\n`;
}
