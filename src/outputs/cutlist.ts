/**
 * The cut list (design §14.1) [OUT-11, DUP-12, JOIN-13, GRAIN-05]. Parts are grouped by what
 * they'd be cut as: the evaluation key (shape, shaping and joinery), material and grain. Linked
 * copies with the same joinery fold into one row with a quantity. Lengths are overall (body plus
 * tenons, R-2). Glued-up panels list their boards beneath them; joints add their loose items.
 */

import { materialInfo } from "../data/index.ts";
import { evalInputs, evaluationKey } from "../geometry/evaluate.ts";
import { lamLength } from "../geometry/parts/bentLam.ts";
import { DERIVED_NAMES, isRound } from "../joints/build.ts";
import { derivedItems, jointContributions, overallSize } from "../joints/contributions.ts";
import { bodySize } from "../model/transforms.ts";
import type { Grain, InstId, Model } from "../model/types.ts";

export interface CutRow {
  kind: "part" | "board" | "derived";
  label: string;
  name: string;
  qty: number;
  /** Overall length, width and thickness; a cylinder's width and thickness are its diameter. */
  length: number;
  width: number;
  thickness: number;
  round: boolean;
  material: string;
  grain: string;
  notes: string;
  insts: InstId[];
}

const GRAIN_TEXT: Record<Grain, string> = { L: "Along length", W: "Along width", none: "" };

/** "Leg 1", "Leg 2" → "Leg"; different names are listed. */
function groupName(names: string[]): string {
  const unique = [...new Set(names)];
  if (unique.length === 1) return unique[0] ?? "";
  const bases = new Set(unique.map((n) => n.replace(/\s*\d+$/, "")));
  if (bases.size === 1) return [...bases][0] ?? "";
  return unique.join(", ");
}

/** A, B, …, Z, AA, AB, … */
export function rowLabel(i: number): string {
  let n = i;
  let s = "";
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

export function cutList(model: Model): CutRow[] {
  const groups = new Map<string, { insts: InstId[] }>();
  for (const inst of Object.values(model.instances)) {
    if (!inst.inCutList) continue;
    const def = model.definitions[inst.defId];
    if (!def || def.kind === "solid" || def.kind === "hardware") continue;
    let key: string;
    try {
      key = evaluationKey(evalInputs(model, inst.id, jointContributions).inputs);
    } catch {
      key = `inst:${inst.id}`;
    }
    const group = `${key}|${JSON.stringify(def.material)}|${def.grain}|${def.gluedUp?.boards ?? 0}`;
    const g = groups.get(group) ?? { insts: [] };
    g.insts.push(inst.id);
    groups.set(group, g);
  }

  const parts: CutRow[] = [];
  for (const { insts } of groups.values()) {
    const first = model.instances[insts[0] as InstId];
    const def = first && model.definitions[first.defId];
    if (!first || !def) continue;
    const overall = overallSize(model, first.id);
    // A cylinder's width and thickness are its diameter; a turning's, its square blank.
    const [length, w, t] =
      def.kind === "cylinder" || def.kind === "turned"
        ? [overall[0], bodySize(def)[1], bodySize(def)[2]]
        : overall;
    const labels = [...new Set(insts.map((i) => model.instances[i]?.label).filter(Boolean))];
    // A bent lamination is cut as its plies: the path's length, T wide, stack ÷ plies thick.
    if (def.kind === "bentLam") {
      const s = def.shape;
      parts.push({
        kind: "part",
        label: labels.join(", "),
        name: groupName(insts.map((i) => model.instances[i]?.name ?? "")),
        qty: insts.length * s.plies,
        length: lamLength(s),
        width: s.thickness,
        thickness: s.stack / s.plies,
        round: false,
        material: materialInfo(def.material).name,
        grain: GRAIN_TEXT[def.grain],
        notes: [`Plies of a ${s.plies}-ply bent lamination`, def.notes].filter(Boolean).join("; "),
        insts,
      });
      continue;
    }
    parts.push({
      kind: "part",
      label: labels.join(", "),
      name: groupName(insts.map((i) => model.instances[i]?.name ?? "")),
      qty: insts.length,
      length,
      width: w,
      thickness: t,
      round: def.kind === "cylinder",
      material: materialInfo(def.material).name,
      grain: GRAIN_TEXT[def.grain],
      notes: def.notes,
      insts: [...insts].sort(),
    });
  }
  // By material, then thickest, longest, widest first; then by name.
  parts.sort(
    (a, b) =>
      a.material.localeCompare(b.material) ||
      b.thickness - a.thickness ||
      b.length - a.length ||
      b.width - a.width ||
      a.name.localeCompare(b.name),
  );

  const out: CutRow[] = [];
  let next = 0;
  for (const row of parts) {
    if (!row.label) row.label = rowLabel(next++);
    out.push(row);
    const first = model.instances[row.insts[0] as InstId];
    const boards = first && model.definitions[first.defId]?.gluedUp?.boards;
    if (boards && boards > 1) {
      // Each board: an equal share of the width plus a jointing allowance [GRAIN-05].
      const jointing = model.settings.units === "in" ? 0.25 : 6;
      out.push({
        ...row,
        kind: "board",
        label: `${row.label}1–${boards}`,
        name: `${row.name} board`,
        qty: row.qty * boards,
        width: row.width / boards + jointing,
        notes: "Glue-up board; width includes jointing allowance",
      });
    }
  }
  for (const d of derivedItems(model)) {
    const name = DERIVED_NAMES[d.kind][0];
    const dowel = isRound(d);
    out.push({
      kind: "derived",
      label: rowLabel(next++),
      name: name.charAt(0).toUpperCase() + name.slice(1),
      qty: d.count,
      length: d.length,
      width: isRound(d) ? d.diameter : d.width,
      thickness: isRound(d) ? d.diameter : d.thickness,
      round: dowel,
      material: dowel
        ? "Dowel stock"
        : d.kind === "looseTenon"
          ? "Tenon stock"
          : d.kind === "biscuit"
            ? "Biscuits"
            : (d.material ?? ""),
      grain: GRAIN_TEXT.L,
      notes: "From joints",
      insts: [],
    });
  }
  return out;
}

/** One CSV field, quoted when needed (RFC 4180). */
export function csvField(v: string | number): string {
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * The cut list as CSV (UTF-8 with a byte-order mark, CRLF line ends, RFC 4180): lengths in the
 * model's display format, then the same as plain decimals for spreadsheets.
 */
export function cutListCsv(rows: readonly CutRow[], fmt: (v: number) => string): string {
  const head = [
    "Label",
    "Name",
    "Qty",
    "Length",
    "Width",
    "Thickness",
    "Material",
    "Grain",
    "Notes",
    "Length (decimal)",
    "Width (decimal)",
    "Thickness (decimal)",
  ];
  const dec = (v: number) => String(Math.round(v * 1e4) / 1e4);
  const lines = rows.map((r) =>
    [
      r.label,
      r.kind === "board" ? `  ${r.name}` : r.name,
      r.qty,
      fmt(r.length),
      r.round ? `⌀${fmt(r.width)}` : fmt(r.width),
      r.round ? "" : fmt(r.thickness),
      r.material,
      r.grain,
      r.notes,
      dec(r.length),
      dec(r.width),
      r.round ? "" : dec(r.thickness),
    ]
      .map(csvField)
      .join(","),
  );
  return `\uFEFF${[head.join(","), ...lines].join("\r\n")}\r\n`;
}

/**
 * Each part's label, the same everywhere: tree, properties, drawings and lists [ORG-04]. A part's
 * own label wins; otherwise its cut-list row's (A, B, C…).
 */
export function partLabels(model: Model): Map<InstId, string> {
  const out = new Map<InstId, string>();
  for (const row of cutList(model))
    if (row.kind === "part")
      for (const i of row.insts) out.set(i, model.instances[i]?.label || row.label);
  return out;
}
