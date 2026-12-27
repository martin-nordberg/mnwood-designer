/**
 * Dimensions on drawing sheets (design §13.1, §13.3) [DIM-01, DIM-02, OUT-02]: the same auto
 * dimensions as the standard views, laid out in paper space at a constant paper text size.
 * Iso and exploded views get none [DIM-02]; detail views dimension the part in its own frame.
 * A view's dimOverrides delete dimensions or move them along their offset [DIM-07].
 */

import { Vector3 } from "three";
import { autoDimensions, dimPoints, isStandardView, stackRows } from "../../dims/auto.ts";
import { jointDimensions } from "../../dims/jointDims.ts";
import { formatForSettings } from "../../model/format.ts";
import type { Model, SheetView, StandardViewName, Vec2 } from "../../model/types.ts";
import { viewBasis } from "../../render/views.ts";
import { scopeInstances, viewExtent } from "./layout.ts";

export interface PaperDim {
  key: string;
  /** The measured points on the drawing, and the dimension line's ends (paper units). */
  a: Vec2;
  b: Vec2;
  la: Vec2;
  lb: Vec2;
  text: { x: number; y: number; angle: number };
  label: string;
}

const inch = (model: Model, x: number) => (model.settings.units === "mm" ? x * 25.4 : x);

/** The model the generator sees: a detail view's part alone at the origin, unrotated. */
function dimModel(model: Model, v: SheetView): { model: Model; ids: Set<string> } | undefined {
  const { ids, local } = scopeInstances(model, v.scope);
  if (!local) return { model, ids: new Set(ids) };
  const id = ids[0];
  const inst = id ? model.instances[id] : undefined;
  if (!id || !inst) return undefined;
  const { link: _link, ...rest } = inst;
  return {
    model: {
      ...model,
      instances: {
        [id]: {
          ...rest,
          placement: { position: [0, 0, 0], rotation: [0, 0, 0, 1], mirrored: false },
        },
      },
    },
    ids: new Set([id]),
  };
}

export function paperDims(model: Model, v: SheetView): PaperDim[] {
  if (!isStandardView(v.source) || v.explode) return [];
  const src = dimModel(model, v);
  if (!src) return [];
  const view = v.source as StandardViewName;
  // Detail views also dimension the part's joinery, from the whole model (the joints need
  // the parts they join) in the part's own frame [OUT-03].
  const local = scopeInstances(model, v.scope).local;
  const part = [...src.ids][0];
  const joinery = local && part ? jointDimensions(model, part, view) : [];
  const dims = [...autoDimensions(src.model, view, src.ids), ...joinery].filter(
    (d) => !v.dimOverrides[d.key]?.deleted,
  );
  // Labels are about 0.5″ wide on paper: no two closer than that share a row.
  const rows = stackRows(dims, inch(model, 0.5) / v.scale);
  const b = viewBasis(view);
  const e = viewExtent(model, v);
  const cx = (e[0] + e[2]) / 2;
  const cy = (e[1] + e[3]) / 2;
  const toPaper = (p: Vector3): Vec2 => [
    v.position[0] + (p.dot(b.right) - cx) * v.scale,
    v.position[1] - (p.dot(b.up) - cy) * v.scale,
  ];
  const size = inch(model, 0.11);
  const first = inch(model, 0.3);
  return dims.map((d) => {
    const [pa, pb] = dimPoints(d, view);
    const a = toPaper(pa);
    const bb = toPaper(pb);
    // The line is stacked out from the baseline (the assembly's edge for a part's size).
    const [qa, qb] = dimPoints(d, view, true).map(toPaper) as [Vec2, Vec2];
    const across = new Vector3();
    across.setComponent(d.acrossAxis, d.side || 1);
    const n: Vec2 = [across.dot(b.right), -across.dot(b.up)];
    const nl = Math.hypot(n[0], n[1]) || 1;
    n[0] /= nl;
    n[1] /= nl;
    const shift = v.dimOverrides[d.key]?.offset?.[0] ?? 0;
    const off = (d.side === 0 ? 0 : first + (rows.get(d.key) ?? 0) * size * 2.6) + shift;
    const la: Vec2 = [qa[0] + n[0] * off, qa[1] + n[1] * off];
    const lb: Vec2 = [qb[0] + n[0] * off, qb[1] + n[1] * off];
    let angle = (Math.atan2(lb[1] - la[1], lb[0] - la[0]) * 180) / Math.PI;
    if (angle > 90.001) angle -= 180;
    if (angle <= -90.001) angle += 180;
    const r = (angle * Math.PI) / 180;
    const up: Vec2 = [Math.sin(r), -Math.cos(r)]; // the reading side of the line
    return {
      key: d.key,
      a,
      b: bb,
      la,
      lb,
      text: {
        x: (la[0] + lb[0]) / 2 + up[0] * size * 0.45,
        y: (la[1] + lb[1]) / 2 + up[1] * size * 0.45,
        angle,
      },
      label: `${d.prefix ?? ""}${formatForSettings(d.value, model.settings, { joinery: d.kind === "joint" })}`,
    };
  });
}

/** A manual dimension's value: its paper length at the view's scale [DIM-11]. */
export function manualValue(a: Vec2, b: Vec2, scale: number): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]) / scale;
}
