/**
 * Joinery dimensions for per-part detail views [OUT-03]: mortise positions and sizes, tenon
 * sizes, dovetail layout, at joinery precision. Works in the part's own frame (detail views draw
 * the part at the origin, unrotated), from what each joint cuts from or adds to it.
 *
 * Each feature is dimensioned once: its size, and how far it is from the part's edges, in the
 * view looking at the face it opens on; its depth (or a tenon's length) in one other view. A
 * joint that makes many solids on a part (dovetails, box joints) is dimensioned as its whole
 * layout plus one of them, with the count.
 */

import type { JointContribution, SolidSpec } from "../geometry/evaluate.ts";
import { jointContributions } from "../joints/contributions.ts";
import { bodySize } from "../model/transforms.ts";
import type { InstId, Model, StandardViewName, Vec3 } from "../model/types.ts";
import { eps } from "../model/units.ts";
import { type AutoDim, type Axis3, VIEW_AXES } from "./auto.ts";

interface Box {
  min: Vec3;
  max: Vec3;
}

function bounds(s: SolidSpec): Box {
  switch (s.kind) {
    case "box":
      return { min: [...s.min], max: [...s.max] };
    case "cylinder": {
      const ax = ({ L: 0, W: 1, T: 2 } as const)[s.axis];
      const min = s.origin.map((v) => v - s.radius) as Vec3;
      const max = s.origin.map((v) => v + s.radius) as Vec3;
      min[ax] = s.origin[ax];
      max[ax] = s.origin[ax] + s.length;
      return { min, max };
    }
    case "union": {
      const out: Box = {
        min: [Infinity, Infinity, Infinity],
        max: [-Infinity, -Infinity, -Infinity],
      };
      for (const p of s.parts) grow(out, bounds(p));
      return out;
    }
    case "trim":
      return bounds(s.spec);
  }
}

function grow(into: Box, b: Box): void {
  for (let i = 0; i < 3; i++) {
    into.min[i] = Math.min(into.min[i] ?? 0, b.min[i] ?? 0);
    into.max[i] = Math.max(into.max[i] ?? 0, b.max[i] ?? 0);
  }
}

interface Feature {
  key: string;
  box: Box;
  cut: boolean;
  /** The axis it opens along (a cut's open face, a tenon's direction). */
  normal: Axis3;
  /** For one solid standing for many: "6× ". */
  prefix?: string;
}

const AX: Axis3[] = [0, 1, 2];

function clipToBody(b: Box, body: Vec3): Box | undefined {
  const min = b.min.map((v) => Math.max(v, 0)) as Vec3;
  const max = b.max.map((v, i) => Math.min(v, body[i] ?? 0)) as Vec3;
  return AX.every((i) => (max[i] ?? 0) - (min[i] ?? 0) > 1e-9) ? { min, max } : undefined;
}

function normalOf(b: Box, body: Vec3, cut: boolean, tol: number): Axis3 | undefined {
  if (!cut) {
    // A tenon or tongue: the axis it reaches out of the body along.
    let best: Axis3 | undefined;
    let out = tol;
    for (const a of AX) {
      const beyond = Math.max((b.max[a] ?? 0) - (body[a] ?? 0), -(b.min[a] ?? 0));
      if (beyond > out) {
        out = beyond;
        best = a;
      }
    }
    return best;
  }
  // A cut: of the axes it reaches the surface along, the one it goes least far into.
  let best: Axis3 | undefined;
  let ratio = Infinity;
  for (const a of AX) {
    const touches = (b.min[a] ?? 0) <= tol || (b.max[a] ?? 0) >= (body[a] ?? 0) - tol;
    if (!touches) continue;
    const r = ((b.max[a] ?? 0) - (b.min[a] ?? 0)) / (body[a] || 1);
    if (r < ratio - 1e-9) {
      ratio = r;
      best = a;
    }
  }
  return best;
}

function featuresOf(jointId: string, c: JointContribution, body: Vec3, tol: number): Feature[] {
  const out: Feature[] = [];
  for (const [cut, solids] of [
    [true, c.cut],
    [false, c.add],
  ] as const) {
    const boxes = solids
      .map((s) => (cut ? clipToBody(bounds(s), body) : bounds(s)))
      .filter((b): b is Box => !!b);
    const base = `j:${jointId}:${c.role}:${cut ? "cut" : "add"}`;
    const one = (box: Box, key: string, prefix?: string) => {
      const normal = normalOf(box, body, cut, tol);
      if (normal !== undefined) out.push({ key, box, cut, normal, prefix });
    };
    if (boxes.length > 2) {
      const all: Box = {
        min: [Infinity, Infinity, Infinity],
        max: [-Infinity, -Infinity, -Infinity],
      };
      for (const b of boxes) grow(all, b);
      one(all, `${base}:all`);
      one(boxes[0] as Box, `${base}:0`, `${boxes.length}× `);
    } else for (const [i, b] of boxes.entries()) one(b, `${base}:${i}`);
  }
  return out;
}

/** The joinery dimensions of a part in one of its detail views (its own frame). */
export function jointDimensions(model: Model, instId: InstId, view: StandardViewName): AutoDim[] {
  const inst = model.instances[instId];
  const def = inst && model.definitions[inst.defId];
  if (!def) return [];
  const body = bodySize(def);
  const tol = eps(model.settings.units);
  const { h, v, d } = VIEW_AXES[view];
  const out: AutoDim[] = [];
  let features: Feature[];
  try {
    features = jointContributions(model, instId).flatMap(({ jointId, contribution }) =>
      featuresOf(jointId, contribution, body, tol),
    );
  } catch {
    return [];
  }
  const seen = new Set<string>();
  const push = (dim: AutoDim) => {
    // Linked copies' joints and mirror-image ends can make the same dimension twice.
    const sig = `${dim.axis}:${dim.from.toFixed(6)}:${dim.to.toFixed(6)}:${dim.acrossAxis}:${dim.side}:${dim.prefix ?? ""}`;
    if (seen.has(sig) || dim.value <= tol) return;
    seen.add(sig);
    out.push(dim);
  };
  for (const f of features) {
    const place = (a: Axis3, c: Axis3) => {
      // Outside the part on the side nearer the feature.
      const mid = ((f.box.min[c] ?? 0) + (f.box.max[c] ?? 0)) / 2;
      const side: 1 | -1 = mid >= (body[c] ?? 0) / 2 ? 1 : -1;
      const across =
        side > 0 ? Math.max(body[c] ?? 0, f.box.max[c] ?? 0) : Math.min(0, f.box.min[c] ?? 0);
      return { acrossAxis: c, across, side, depth: f.box.max[d] ?? 0, axis: a };
    };
    const size = (a: Axis3, c: Axis3, kind: string) => {
      const from = f.box.min[a] ?? 0;
      const to = f.box.max[a] ?? 0;
      // Right through the part (a cut) or along all of it (a tongue) needs no size: the part's
      // own shows it.
      if (from <= tol && to >= (body[a] ?? 0) - tol) return;
      push({
        key: `${f.key}:${kind}:${a}`,
        kind: "joint",
        from,
        to,
        value: to - from,
        prefix: f.prefix,
        ...place(a, c),
      });
    };
    const position = (a: Axis3, c: Axis3) => {
      const lo = f.box.min[a] ?? 0;
      const hi = f.box.max[a] ?? 0;
      const fromLow = lo;
      const fromHigh = (body[a] ?? 0) - hi;
      if (Math.min(fromLow, fromHigh) <= tol || f.prefix) return;
      const low = fromLow <= fromHigh;
      const from = low ? 0 : hi;
      const to = low ? lo : (body[a] ?? 0);
      push({ key: `${f.key}:at:${a}`, kind: "joint", from, to, value: to - from, ...place(a, c) });
    };
    if (d === f.normal) {
      for (const [a, c] of [
        [h, v],
        [v, h],
      ] as const) {
        size(a, c, "size");
        position(a, c);
      }
    } else if ((f.normal === h || f.normal === v) && !f.prefix) {
      // Depth (or length) in the view looking along the lowest other axis.
      const depthView = AX.find((a) => a !== f.normal);
      if (d !== depthView) continue;
      const a = f.normal;
      const c = a === h ? v : h;
      if (f.cut) size(a, c, "depth");
      else {
        const outHi = (f.box.max[a] ?? 0) - (body[a] ?? 0);
        const from = outHi > tol ? (body[a] ?? 0) : (f.box.min[a] ?? 0);
        const to = outHi > tol ? (f.box.max[a] ?? 0) : 0;
        push({
          key: `${f.key}:length:${a}`,
          kind: "joint",
          from,
          to,
          value: to - from,
          prefix: f.prefix,
          ...place(a, c),
        });
      }
    }
  }
  return out;
}
