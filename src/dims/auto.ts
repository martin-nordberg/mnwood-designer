/**
 * Automatic dimensions for the six standard views (design §13.1) [DIM-01, DIM-02, DIM-10].
 *
 * 1. Part sizes: the L, W and T that lie in the view plane, once per definition (on its first
 *    instance) and once per span: parts of the same size in the same place along the axis share
 *    one. Outside the assembly, below it (across) and to its right (up), with extension lines
 *    from the part.
 * 2. Overall: the visible parts' extents, on the same sides, outermost; left out where a part's
 *    size already spans it.
 * 3. Gaps: between neighbouring parts whose facing faces have empty space between them and that
 *    overlap across the view; equal gaps on the same line are shown once.
 *
 * stackRows nests each side's dimensions: a shorter one is always nearer the assembly than a
 * longer one it overlaps [DIM-13].
 *
 * Every dimension has a stable key (overrides are stored by it [DIM-03, DIM-07]) and says what it
 * drives: a part's size (stretched from its + face) or a gap (the far part moves) [DIM-09].
 */

import { Box3, type Matrix4, Vector3 } from "three";
import { bodySize, localBox, worldMatrix } from "../model/transforms.ts";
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
  /**
   * Where the dimension sits: a coordinate on the other in-plane axis (its extension lines
   * start there), and its depth.
   */
  acrossAxis: Axis3;
  across: number;
  depth: number;
  /**
   * The coordinate on `acrossAxis` its dimension line is stacked out from, when that isn't
   * `across`: the assembly's edge, for a part's size drawn outside the assembly.
   */
  base?: number;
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
function localAlong(m: Matrix4, world: Axis3): { axis: Axis3; sign: 1 | -1 } | undefined {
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
  // Each part's world matrix once: its box and its axes both come from it.
  const mats = new Map(ids.map((id) => [id, worldMatrix(model, id)]));
  const boxes = new Map(
    ids.map((id) => {
      const def = model.definitions[model.instances[id]?.defId ?? ""];
      const box = def ? localBox(def).applyMatrix4(mats.get(id) as Matrix4) : new Box3();
      return [id, box];
    }),
  );
  const all = new Box3();
  for (const b of boxes.values()) all.union(b);
  const out: AutoDim[] = [];

  // Below the assembly for dimensions across the view, to its right for those up it.
  const placeFor = (axis: Axis3) =>
    axis === h
      ? { acrossAxis: v, base: all.min.getComponent(v), side: -1 as const }
      : { acrossAxis: h, base: all.max.getComponent(h), side: 1 as const };
  const spanKey = (axis: Axis3, from: number, to: number, prefix = "") =>
    `${axis}:${from.toFixed(4)}:${to.toFixed(4)}:${prefix}`;

  // 1. Part sizes: once per definition, and once per span along the axis.
  const seenDefs = new Set<string>();
  const seenSpans = new Set<string>();
  for (const id of ids) {
    const inst = model.instances[id];
    const def = inst && model.definitions[inst.defId];
    const b = boxes.get(id);
    if (!inst || !def || !b || seenDefs.has(def.id)) continue;
    let any = false;
    for (const axis of [h, v] as const) {
      const local = localAlong(mats.get(id) as Matrix4, axis);
      if (!local) continue;
      any = true;
      const size = bodySize(def)[local.axis] ?? 0;
      const name = "LWT"[local.axis] as "L" | "W" | "T";
      const prefix = def.kind === "cylinder" && name !== "L" ? "⌀" : undefined;
      const from = b.min.getComponent(axis);
      const to = b.max.getComponent(axis);
      const span = spanKey(axis, from, to, prefix);
      if (seenSpans.has(span)) continue;
      seenSpans.add(span);
      const place = placeFor(axis);
      out.push({
        key: `size:${def.id}:${name}:${view}`,
        kind: "size",
        axis,
        from,
        to,
        acrossAxis: place.acrossAxis,
        // The extension lines start at the part's edge nearer the dimension.
        across:
          place.side < 0
            ? b.min.getComponent(place.acrossAxis)
            : b.max.getComponent(place.acrossAxis),
        base: place.base,
        depth: b.min.getComponent(d),
        side: place.side,
        value: size,
        inst: id,
        drive: { kind: "size", inst: id, face: `${name}+` },
        prefix,
      });
    }
    if (any) seenDefs.add(def.id);
  }

  // 2. Overall, unless a part's size already spans the whole assembly.
  for (const axis of [h, v] as const) {
    const from = all.min.getComponent(axis);
    const to = all.max.getComponent(axis);
    if (seenSpans.has(spanKey(axis, from, to))) continue;
    const place = placeFor(axis);
    out.push({
      key: `overall:${AXIS_NAME[axis]}:${view}`,
      kind: "overall",
      axis,
      from,
      to,
      acrossAxis: place.acrossAxis,
      across: place.base,
      depth: all.min.getComponent(d),
      side: place.side,
      value: to - from,
    });
  }

  // 3. Gaps between neighbours that overlap across the view. Every pair is compared, so the
  // boxes are read into plain arrays first (500 parts: 250 000 pairs per axis) [NFR-02].
  const n = ids.length;
  const lo = [0, 1, 2].map((k) =>
    Float64Array.from(ids, (id) => boxes.get(id)?.min.getComponent(k) ?? 0),
  );
  const hi = [0, 1, 2].map((k) =>
    Float64Array.from(ids, (id) => boxes.get(id)?.max.getComponent(k) ?? 0),
  );
  const seenGaps = new Set<string>();
  for (const [axis, acrossAxis] of [
    [h, v],
    [v, h],
  ] as const) {
    const lA = lo[axis] as Float64Array;
    const hA = hi[axis] as Float64Array;
    const lX = lo[acrossAxis] as Float64Array;
    const hX = hi[acrossAxis] as Float64Array;
    // The parts in order of where they start along the axis, and the longest one: the nearest
    // neighbour and the parts between are then found from a window of that order.
    const order = Int32Array.from(ids.keys()).sort((p, q) => (lA[p] as number) - (lA[q] as number));
    const starts = Float64Array.from(order, (i) => lA[i] as number);
    let longest = 0;
    for (let i = 0; i < n; i++) longest = Math.max(longest, (hA[i] as number) - (lA[i] as number));
    /** The first place in `starts` beyond `x` (or at it, when `inclusive`). */
    const firstAfter = (x: number, inclusive: boolean) => {
      let lo = 0;
      let hi = n;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        const s = starts[mid] as number;
        if (inclusive ? s < x : s <= x) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    };
    for (let a = 0; a < n; a++) {
      const a1 = hA[a] as number;
      const aX0 = lX[a] as number;
      const aX1 = hX[a] as number;
      // The nearest part beyond this one that faces it across the view; of parts within the
      // tolerance of the nearest, the first in the model.
      let best = -1;
      let bestAt = 0;
      let bestLo = 0;
      let bestHi = 0;
      let nearest = 0;
      for (let k = firstAfter(a1 + tol, false); k < n; k++) {
        const b0 = starts[k] as number;
        if (best >= 0 && b0 > nearest + tol) break;
        const b = order[k] as number;
        if (b === a) continue;
        const l = Math.max(aX0, lX[b] as number);
        const r = Math.min(aX1, hX[b] as number);
        if (r - l <= tol) continue;
        if (best < 0) nearest = b0;
        if (best < 0 || b < best) {
          best = b;
          bestAt = b0;
          bestLo = l;
          bestHi = r;
        }
      }
      if (best < 0) continue;
      // Parts in between cover some of the span; the dimension goes in the widest open stretch.
      // One dimension per line: a line already drawn needs no second look.
      const line = `${AXIS_NAME[axis]}:${a1.toFixed(4)}:${bestAt.toFixed(4)}`;
      if (seenGaps.has(line)) continue;
      // The open stretches as flat [from, to] pairs, copied only when a part splits one.
      let open: number[] = [bestLo, bestHi];
      // Only parts starting before the neighbour and ending beyond this one can be between.
      const end = firstAfter(bestAt - tol, true);
      for (let k = firstAfter(a1 - longest, true); k < end; k++) {
        const c = order[k] as number;
        if (c === a || c === best) continue;
        const c0A = lA[c] as number;
        const c1A = hA[c] as number;
        if (c1A <= a1 + tol || c0A >= bestAt - tol) continue;
        // A part reaching past both ends (a back behind the shelves) isn't between them.
        if (c0A < a1 - tol && c1A > bestAt + tol) continue;
        const c0 = lX[c] as number;
        const c1 = hX[c] as number;
        let hits = false;
        for (let i = 0; i < open.length; i += 2)
          if (!(c1 <= (open[i] as number) || c0 >= (open[i + 1] as number))) {
            hits = true;
            break;
          }
        if (!hits) continue;
        const next: number[] = [];
        for (let i = 0; i < open.length; i += 2) {
          const o0 = open[i] as number;
          const o1 = open[i + 1] as number;
          if (c1 <= o0 || c0 >= o1) next.push(o0, o1);
          else {
            if (c0 - o0 > tol) next.push(o0, c0);
            if (o1 - c1 > tol) next.push(c1, o1);
          }
        }
        open = next;
      }
      // The widest stretch; the first of equals.
      let widest: [number, number] | undefined;
      for (let i = 0; i < open.length; i += 2) {
        const o0 = open[i] as number;
        const o1 = open[i + 1] as number;
        if (!widest || o1 - o0 > widest[1] - widest[0]) widest = [o0, o1];
      }
      if (!widest) continue;
      seenGaps.add(line);
      const aId = ids[a] as InstId;
      const bId = ids[best] as InstId;
      out.push({
        key: `gap:${aId}|${bId}:${AXIS_NAME[axis]}:${view}`,
        kind: "gap",
        axis,
        from: a1,
        to: bestAt,
        acrossAxis,
        // Staggered so gaps that cross don't put their values on top of each other.
        across: widest[0] + (widest[1] - widest[0]) * (axis === h ? 0.35 : 0.6),
        depth: ((lo[d]?.[best] ?? 0) + (hi[d]?.[best] ?? 0)) / 2,
        side: 0,
        value: bestAt - a1,
        inst: aId,
        drive: { kind: "gap", move: bId, axis },
      });
    }
  }
  return out.filter((x) => x.value > tol);
}

/**
 * The world endpoints of a dimension's measured span (before it's pushed out): where its
 * extension lines start, or with `onBase` where its dimension line's row 0 is measured from.
 */
export function dimPoints(
  dim: AutoDim,
  view: StandardViewName,
  onBase = false,
): [Vector3, Vector3] {
  const { d } = VIEW_AXES[view];
  const across = onBase ? (dim.base ?? dim.across) : dim.across;
  const at = (t: number) => {
    const p = new Vector3();
    p.setComponent(dim.axis, t);
    p.setComponent(dim.acrossAxis, across);
    p.setComponent(d, dim.depth);
    return p;
  };
  return [at(dim.from), at(dim.to)];
}

/**
 * Stack dimensions in rows away from the geometry so none overlap on the same baseline, and
 * nest them: shortest first, each one row beyond every shorter one it overlaps, so a shorter
 * dimension is always nearer the geometry than a longer one over it [DIM-13]. Of equal
 * lengths, an overall goes outside. A short dimension counts as at least `minWidth` wide (its
 * text, in model units), so neighbours' labels don't collide. Returns the row of each
 * dimension by key.
 */
export function stackRows(dims: readonly AutoDim[], minWidth = 0): Map<string, number> {
  const rows = new Map<string, number>();
  const placed = new Map<string, { span: [number, number]; row: number }[]>();
  const order = [...dims]
    .filter((x) => x.side !== 0)
    .sort(
      (a, b) => a.value - b.value || Number(a.kind === "overall") - Number(b.kind === "overall"),
    );
  for (const dim of order) {
    const line = `${dim.axis}:${dim.side}:${dim.acrossAxis}:${(dim.base ?? dim.across).toFixed(3)}`;
    const lane = placed.get(line) ?? [];
    const lo = Math.min(dim.from, dim.to);
    const hi = Math.max(dim.from, dim.to);
    const grow = Math.max(0, minWidth - (hi - lo)) / 2;
    const span: [number, number] = [lo - grow, hi + grow];
    let row = 0;
    for (const p of lane)
      if (span[0] < p.span[1] - 1e-6 && span[1] > p.span[0] + 1e-6) row = Math.max(row, p.row + 1);
    lane.push({ span, row });
    placed.set(line, lane);
    rows.set(dim.key, row);
  }
  for (const dim of dims) if (!rows.has(dim.key)) rows.set(dim.key, 0);
  return rows;
}
