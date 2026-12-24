/**
 * Automatic dimensions for the six standard views (design §13.1) [DIM-01, DIM-02, DIM-10].
 *
 * 1. Overall: the visible parts' extents along the view's two axes (below and to the left).
 * 2. Part sizes: the L, W and T that lie in the view plane, once per definition (on its first
 *    instance), above and to the right of the part.
 * 3. Gaps: between neighbouring parts whose facing faces have empty space between them and that
 *    overlap across the view; equal gaps on the same line are shown once.
 *
 * Every dimension has a stable key (overrides are stored by it [DIM-03, DIM-07]) and says what it
 * drives: a part's size (stretched from its + face) or a gap (the far part moves) [DIM-09].
 */

import { Box3, Vector3 } from "three";
import { bodySize, worldBox, worldMatrix } from "../model/transforms.ts";
import type { FaceName, InstId, Model, StandardViewName } from "../model/types.ts";
import { eps } from "../model/units.ts";

export type Axis3 = 0 | 1 | 2;

/** The world axes across (h), up (v) and into (d) each standard view. */
export const VIEW_AXES: Record<StandardViewName, { h: Axis3; v: Axis3; d: Axis3 }> = {
  front: { h: 0, v: 2, d: 1 },
  back: { h: 0, v: 2, d: 1 },
  left: { h: 1, v: 2, d: 0 },
  right: { h: 1, v: 2, d: 0 },
  top: { h: 0, v: 1, d: 2 },
  bottom: { h: 0, v: 1, d: 2 },
};
export const STANDARD_VIEWS = Object.keys(VIEW_AXES) as StandardViewName[];
export const isStandardView = (v: string): v is StandardViewName => v in VIEW_AXES;

export type Drive =
  { kind: "size"; inst: InstId; face: FaceName } | { kind: "gap"; move: InstId; axis: Axis3 };

export interface AutoDim {
  key: string;
  /** "joint": joinery on a detail view, at joinery precision [OUT-03]. */
  kind: "overall" | "size" | "gap" | "joint";
  /** The world axis measured, from `from` to `to` along it. */
  axis: Axis3;
  from: number;
  to: number;
  /** Where the dimension sits: a coordinate on the other in-plane axis, and its depth. */
  acrossAxis: Axis3;
  across: number;
  depth: number;
  /** Which way it's pushed out from `across`: +1, −1, or 0 (inside a gap). */
  side: 1 | -1 | 0;
  value: number;
  /** The instance whose overrides it follows ("relative to its part") [DIM-03]. */
  inst?: InstId;
  drive?: Drive;
  prefix?: string;
}

const AXIS_NAME = "xyz";

function shownParts(model: Model, isolated?: ReadonlySet<InstId>): InstId[] {
  return Object.values(model.instances)
    .filter((i) => i.visible && (!isolated || isolated.has(i.id)))
    .map((i) => i.id);
}

/** The local axis of an instance lying along a world axis, with the sign of its + face. */
function localAlong(
  model: Model,
  inst: InstId,
  world: Axis3,
): { axis: Axis3; sign: 1 | -1 } | undefined {
  const m = worldMatrix(model, inst);
  for (const i of [0, 1, 2] as const) {
    const c = new Vector3().setFromMatrixColumn(m, i).normalize();
    const v = c.getComponent(world);
    if (Math.abs(Math.abs(v) - 1) < 1e-6) return { axis: i, sign: v > 0 ? 1 : -1 };
  }
  return undefined;
}

export function autoDimensions(
  model: Model,
  view: StandardViewName,
  isolated?: ReadonlySet<InstId>,
): AutoDim[] {
  const { h, v, d } = VIEW_AXES[view];
  const tol = eps(model.settings.units);
  const ids = shownParts(model, isolated);
  if (!ids.length) return [];
  const boxes = new Map(ids.map((id) => [id, worldBox(model, id)]));
  const all = new Box3();
  for (const b of boxes.values()) all.union(b);
  const out: AutoDim[] = [];
  const mid = (b: Box3, k: Axis3) => (b.min.getComponent(k) + b.max.getComponent(k)) / 2;

  // 1. Overall.
  for (const [axis, acrossAxis] of [
    [h, v],
    [v, h],
  ] as const)
    out.push({
      key: `overall:${AXIS_NAME[axis]}:${view}`,
      kind: "overall",
      axis,
      from: all.min.getComponent(axis),
      to: all.max.getComponent(axis),
      acrossAxis,
      across: all.min.getComponent(acrossAxis),
      depth: all.min.getComponent(d),
      side: -1,
      value: all.max.getComponent(axis) - all.min.getComponent(axis),
    });

  // 2. Part sizes, once per definition, and once per place (parts behind one another).
  const seenDefs = new Set<string>();
  const seenSpans = new Set<string>();
  for (const id of ids) {
    const inst = model.instances[id];
    const def = inst && model.definitions[inst.defId];
    const b = boxes.get(id);
    if (!inst || !def || !b || seenDefs.has(def.id)) continue;
    let any = false;
    for (const [axis, acrossAxis] of [
      [h, v],
      [v, h],
    ] as const) {
      const local = localAlong(model, id, axis);
      if (!local) continue;
      any = true;
      const size = bodySize(def)[local.axis] ?? 0;
      const name = "LWT"[local.axis] as "L" | "W" | "T";
      const span = `${axis}:${b.min.getComponent(axis).toFixed(4)}:${b.max.getComponent(axis).toFixed(4)}:${b.max.getComponent(acrossAxis).toFixed(4)}`;
      if (seenSpans.has(span)) continue;
      seenSpans.add(span);
      out.push({
        key: `size:${def.id}:${name}:${view}`,
        kind: "size",
        axis,
        from: b.min.getComponent(axis),
        to: b.max.getComponent(axis),
        acrossAxis,
        across: b.max.getComponent(acrossAxis),
        depth: b.min.getComponent(d),
        side: 1,
        value: size,
        inst: id,
        drive: { kind: "size", inst: id, face: `${name}+` },
        prefix: def.kind === "cylinder" && name !== "L" ? "⌀" : undefined,
      });
    }
    if (any) seenDefs.add(def.id);
  }

  // 3. Gaps between neighbours that overlap across the view.
  const seenGaps = new Set<string>();
  for (const [axis, acrossAxis] of [
    [h, v],
    [v, h],
  ] as const) {
    for (const a of ids) {
      const A = boxes.get(a) as Box3;
      const a1 = A.max.getComponent(axis);
      let best: { id: InstId; at: number; lo: number; hi: number } | undefined;
      for (const b of ids) {
        if (b === a) continue;
        const B = boxes.get(b) as Box3;
        const b0 = B.min.getComponent(axis);
        if (b0 <= a1 + tol) continue;
        const lo = Math.max(A.min.getComponent(acrossAxis), B.min.getComponent(acrossAxis));
        const hi = Math.min(A.max.getComponent(acrossAxis), B.max.getComponent(acrossAxis));
        if (hi - lo <= tol) continue;
        if (!best || b0 < best.at - tol) best = { id: b, at: b0, lo, hi };
      }
      if (!best) continue;
      // Parts in between cover some of the span; the dimension goes in the widest open stretch.
      let open: [number, number][] = [[best.lo, best.hi]];
      for (const c of ids) {
        if (c === a || c === best.id) continue;
        const C = boxes.get(c) as Box3;
        if (C.max.getComponent(axis) <= a1 + tol || C.min.getComponent(axis) >= best.at - tol)
          continue;
        // A part reaching past both ends (a back behind the shelves) isn't between them.
        if (C.min.getComponent(axis) < a1 - tol && C.max.getComponent(axis) > best.at + tol)
          continue;
        const c0 = C.min.getComponent(acrossAxis);
        const c1 = C.max.getComponent(acrossAxis);
        open = open.flatMap(([o0, o1]): [number, number][] =>
          c1 <= o0 || c0 >= o1
            ? [[o0, o1]]
            : (
                [
                  [o0, c0],
                  [c1, o1],
                ] as [number, number][]
              ).filter(([x, y]) => y - x > tol),
        );
      }
      const widest = open.sort((p, q) => q[1] - q[0] - (p[1] - p[0]))[0];
      if (!widest) continue;
      const line = `${AXIS_NAME[axis]}:${a1.toFixed(4)}:${best.at.toFixed(4)}`;
      if (seenGaps.has(line)) continue;
      seenGaps.add(line);
      out.push({
        key: `gap:${a}|${best.id}:${AXIS_NAME[axis]}:${view}`,
        kind: "gap",
        axis,
        from: a1,
        to: best.at,
        acrossAxis,
        // Staggered so gaps that cross don't put their values on top of each other.
        across: widest[0] + (widest[1] - widest[0]) * (axis === h ? 0.35 : 0.6),
        depth: mid(boxes.get(best.id) as Box3, d),
        side: 0,
        value: best.at - a1,
        inst: a,
        drive: { kind: "gap", move: best.id, axis },
      });
    }
  }
  return out.filter((x) => x.value > tol);
}

/** The world endpoints of a dimension's measured span (before it's pushed out). */
export function dimPoints(dim: AutoDim, view: StandardViewName): [Vector3, Vector3] {
  const { d } = VIEW_AXES[view];
  const at = (t: number) => {
    const p = new Vector3();
    p.setComponent(dim.axis, t);
    p.setComponent(dim.acrossAxis, dim.across);
    p.setComponent(d, dim.depth);
    return p;
  };
  return [at(dim.from), at(dim.to)];
}

/**
 * Stack dimensions in rows away from the geometry, shortest first, so none overlap on the same
 * baseline [DIM-13]. A short dimension counts as at least `minWidth` wide (its text, in model
 * units), so neighbours' labels don't collide. Returns the row of each dimension by key.
 */
export function stackRows(dims: readonly AutoDim[], minWidth = 0): Map<string, number> {
  const rows = new Map<string, number>();
  const placed = new Map<string, [number, number][][]>();
  const order = [...dims].filter((x) => x.side !== 0).sort((a, b) => a.value - b.value);
  for (const dim of order) {
    const line = `${dim.axis}:${dim.side}:${dim.acrossAxis}:${dim.across.toFixed(3)}`;
    const lanes = placed.get(line) ?? [];
    let row = 0;
    const lo = Math.min(dim.from, dim.to);
    const hi = Math.max(dim.from, dim.to);
    const grow = Math.max(0, minWidth - (hi - lo)) / 2;
    const span: [number, number] = [lo - grow, hi + grow];
    while (lanes[row]?.some(([a, b]) => span[0] < b - 1e-6 && span[1] > a + 1e-6)) row++;
    const lane = lanes[row] ?? [];
    lane.push(span);
    lanes[row] = lane;
    placed.set(line, lanes);
    rows.set(dim.key, row);
  }
  for (const dim of dims) if (!rows.has(dim.key)) rows.set(dim.key, 0);
  return rows;
}
