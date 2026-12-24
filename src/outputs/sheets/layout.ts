/**
 * Drawing sheets (design §13.3, §13.4) [OUT-01, OUT-02]: paper regions, view extents, standard
 * scales and the default sheet set. Paper coordinates are in the model's units with y down, from
 * the paper's top-left corner; a view's `position` is the center of its extent on the paper.
 */

import { type Box3, Matrix4, Vector3 } from "three";
import { explodeOffsets } from "../../model/explode.ts";
import { localBox, worldMatrix } from "../../model/transforms.ts";
import type {
  AsmId,
  DefId,
  InstId,
  ItemRef,
  Model,
  Sheet,
  SheetView,
  StandardViewName,
  Units,
  Vec2,
} from "../../model/types.ts";
import { viewBasis } from "../../render/views.ts";
import { cutList } from "../cutlist.ts";
import { defaultPaper, paperSize } from "./paper.ts";

export type SheetSource = StandardViewName | "iso";

/** Standard drawing scales (design §13.4), largest first. */
export const STANDARD_SCALES: Record<Units, number[]> = {
  in: [1, 1 / 2, 1 / 4, 1 / 8, 1 / 12, 1 / 16, 1 / 24, 1 / 32],
  mm: [1, 1 / 2, 1 / 5, 1 / 10, 1 / 20, 1 / 25, 1 / 50],
};

/** "1:8", "1:1", "2:1". */
export function scaleLabel(scale: number): string {
  if (scale >= 1) return `${Math.round(scale * 100) / 100}:1`;
  return `1:${Math.round((1 / scale) * 100) / 100}`;
}

/** Inches to the model's units. */
const inch = (units: Units, x: number) => (units === "mm" ? x * 25.4 : x);

export interface Regions {
  paper: [number, number];
  /** The border: x, y, width, height. */
  border: [number, number, number, number];
  titleBlock: [number, number, number, number];
  partsTable?: [number, number, number, number];
  /** Where views go. */
  area: [number, number, number, number];
}

export function sheetRegions(
  sheet: Pick<Sheet, "paper" | "orientation" | "partsTable">,
  units: Units,
): Regions {
  const [W, H] = paperSize(sheet, units);
  const m = inch(units, 0.375);
  const border: Regions["border"] = [m, m, W - 2 * m, H - 2 * m];
  const tbW = Math.min(inch(units, 3.5), border[2] * 0.5);
  const tbH = inch(units, 1.1);
  const titleBlock: Regions["titleBlock"] = [W - m - tbW, H - m - tbH, tbW, tbH];
  const g = inch(units, 0.25);
  if (sheet.partsTable) {
    const partsTable: Regions["partsTable"] = [W - m - tbW, m, tbW, H - 2 * m - tbH];
    return {
      paper: [W, H],
      border,
      titleBlock,
      partsTable,
      area: [m + g, m + g, W - 2 * m - tbW - 2 * g, H - 2 * m - 2 * g],
    };
  }
  return {
    paper: [W, H],
    border,
    titleBlock,
    area: [m + g, m + g, W - 2 * m - 2 * g, H - 2 * m - tbH - 2 * g],
  };
}

/** The instances in a view's scope, and whether they're drawn in their own frame (a detail). */
export function scopeInstances(model: Model, scope: string): { ids: InstId[]; local: boolean } {
  if (scope === "model")
    return {
      ids: Object.keys(model.instances).filter((id) => model.instances[id]?.visible),
      local: false,
    };
  if (model.assemblies[scope]) {
    const walk = (items: ItemRef[]): InstId[] =>
      items.flatMap((i) =>
        i.kind === "inst" ? [i.id] : walk(model.assemblies[i.id]?.children ?? []),
      );
    return { ids: walk(model.assemblies[scope]?.children ?? []), local: false };
  }
  if (model.definitions[scope]) {
    const inst = Object.values(model.instances).find((i) => i.defId === scope);
    return { ids: inst ? [inst.id] : [], local: true };
  }
  return { ids: [], local: false };
}

/** A view's projected extent: [minX, minY, maxX, maxY] along the view's right and up. */
export function viewExtent(
  model: Model,
  view: Pick<SheetView, "source" | "scope" | "explode">,
): [number, number, number, number] {
  const b = viewBasis((view.source as SheetSource) ?? "front");
  const { ids, local } = scopeInstances(model, view.scope);
  const offsets = view.explode ? explodeOffsets(model, view.explode) : undefined;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const id of ids) {
    const inst = model.instances[id];
    const def = inst && model.definitions[inst.defId];
    if (!def) continue;
    const m = local ? new Matrix4() : worldMatrix(model, id);
    const o = offsets?.get(id);
    if (o && !local) m.premultiply(new Matrix4().makeTranslation(o[0], o[1], o[2]));
    const box: Box3 = localBox(def);
    for (const x of [box.min.x, box.max.x])
      for (const y of [box.min.y, box.max.y])
        for (const z of [box.min.z, box.max.z]) {
          const p = new Vector3(x, y, z).applyMatrix4(m);
          const px = p.dot(b.right);
          const py = p.dot(b.up);
          minX = Math.min(minX, px);
          maxX = Math.max(maxX, px);
          minY = Math.min(minY, py);
          maxY = Math.max(maxY, py);
        }
  }
  if (!Number.isFinite(minX)) return [0, 0, 0, 0];
  return [minX, minY, maxX, maxY];
}

const sizeOf = (e: [number, number, number, number]) => [e[2] - e[0], e[3] - e[1]] as const;

/** The largest standard scale at which `w × h` fits in `aw × ah`; the smallest if none does. */
export function fitScale(w: number, h: number, aw: number, ah: number, units: Units): number {
  const scales = STANDARD_SCALES[units];
  return (
    scales.find((s) => w * s <= aw + 1e-9 && h * s <= ah + 1e-9) ??
    (scales[scales.length - 1] as number)
  );
}

/**
 * Third-angle front, top and right views of a scope, plus an iso in the free corner, laid out
 * in `area` at a common fitted scale (the iso at its own).
 */
function threeViews(
  model: Model,
  idPrefix: string,
  scope: string,
  area: [number, number, number, number],
  options: { iso?: boolean; explodeIso?: number } = {},
): SheetView[] {
  const units = model.settings.units;
  const gap = inch(units, 0.9); // room for dimensions between views
  const ext = (source: SheetSource, explode?: number) =>
    viewExtent(model, { source, scope, explode });
  const [fw, fh] = sizeOf(ext("front"));
  const [, th] = sizeOf(ext("top"));
  const [rw] = sizeOf(ext("right"));
  const [ax, ay, aw, ah] = area;
  const isoRoom = options.iso ? 0.35 : 0;
  const s = fitScale(
    fw + rw * (1 + isoRoom),
    fh + th,
    aw - gap * (options.iso ? 2 : 1),
    ah - gap,
    units,
  );
  const blockW = (fw + rw) * s + gap;
  const blockH = (fh + th) * s + gap;
  const left = ax + Math.max(0, (aw - blockW - (options.iso ? rw * s * isoRoom + gap : 0)) / 2);
  const bottom = ay + ah - Math.max(0, (ah - blockH) / 2);
  const view = (
    id: string,
    source: SheetSource,
    x: number,
    y: number,
    scale = s,
    explode?: number,
  ): SheetView => ({
    id: `${idPrefix}-${id}`,
    source,
    scale,
    position: [x, y] as Vec2,
    scope,
    dimOverrides: {},
    ...(explode ? { explode } : {}),
  });
  const front = view("front", "front", left + (fw * s) / 2, bottom - (fh * s) / 2);
  const top = view("top", "top", front.position[0], bottom - fh * s - gap - (th * s) / 2);
  const right = view("right", "right", left + fw * s + gap + (rw * s) / 2, front.position[1]);
  const out = [front, top, right];
  if (options.iso) {
    // The corner above the right view and beside the top view.
    const x0 = left + fw * s + gap;
    const y1 = bottom - fh * s - gap;
    const cw = ax + aw - x0;
    const ch = y1 - ay;
    const [iw, ih] = sizeOf(ext("iso", options.explodeIso));
    if (cw > 0 && ch > 0) {
      const is = fitScale(iw, ih, cw, ch, units);
      out.push(view("iso", "iso", x0 + cw / 2, ay + ch / 2, is, options.explodeIso));
    }
  }
  return out;
}

/** The default sheet set (design §13.4) [OUT-01]: overall, one per assembly, then details. */
export function defaultSheets(model: Model): Sheet[] {
  const units = model.settings.units;
  const paper = defaultPaper(units);
  const base = { paper, orientation: "landscape" as const, titleBlock: {} };
  const sheets: Sheet[] = [];
  if (!Object.keys(model.instances).length) return sheets;
  const overall: Sheet = { ...base, id: "overall", name: "Overall", partsTable: true, views: [] };
  overall.views = threeViews(model, "overall", "model", sheetRegions(overall, units).area, {
    iso: true,
  });
  sheets.push(overall);
  for (const asm of Object.values(model.assemblies)) {
    const ids = scopeInstances(model, asm.id).ids;
    if (ids.length < 2) continue;
    const hasJoints = Object.values(model.joints).some(
      (j) => ids.includes(j.host.inst) && ids.includes(j.guest.inst),
    );
    const sheet: Sheet = { ...base, id: `asm-${asm.id}`, name: asm.name, views: [] };
    sheet.views = threeViews(model, sheet.id, asm.id, sheetRegions(sheet, units).area, {
      iso: true,
      explodeIso: hasJoints ? 0.6 : undefined,
    });
    sheets.push(sheet);
  }
  // Details: one block per unique part, four to a sheet, in cut-list order [OUT-03].
  const defs: DefId[] = [];
  for (const row of cutList(model)) {
    if (row.kind !== "part") continue;
    const def = model.instances[row.insts[0] ?? ""]?.defId;
    if (def && !defs.includes(def)) defs.push(def);
  }
  for (let i = 0; i < defs.length; i += 4) {
    const sheet: Sheet = {
      ...base,
      id: `detail-${i / 4 + 1}`,
      name: `Details ${i / 4 + 1}`,
      views: [],
    };
    const [ax, ay, aw, ah] = sheetRegions(sheet, units).area;
    const group = defs.slice(i, i + 4);
    const cols = group.length > 1 ? 2 : 1;
    const rows = group.length > 2 ? 2 : 1;
    group.forEach((def, k) => {
      const cw = aw / cols;
      const ch = ah / rows;
      const cell: [number, number, number, number] = [
        ax + (k % cols) * cw,
        ay + Math.floor(k / cols) * ch,
        cw,
        ch,
      ];
      sheet.views.push(...threeViews(model, `${sheet.id}-${def}`, def, cell));
    });
    sheets.push(sheet);
  }
  return sheets;
}

/** The model's sheets: its own, or the default set until it has any [OUT-01]. */
export function sheetsOf(model: Model): Sheet[] {
  return model.sheets ?? defaultSheets(model);
}

/** A detail view's caption: the cut-list label and part name, e.g. "A — Leg (4)". */
export function detailCaption(model: Model, defId: DefId): string | undefined {
  const row = cutList(model).find(
    (r) => r.kind === "part" && r.insts.some((i) => model.instances[i]?.defId === defId),
  );
  if (!row) return undefined;
  return `${row.label} — ${row.name}${row.qty > 1 ? ` (${row.qty})` : ""}`;
}

export const isAsm = (model: Model, scope: string): scope is AsmId => !!model.assemblies[scope];
