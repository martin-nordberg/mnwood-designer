/**
 * Shaping (design §7.3 steps 3 and 4, §7.6) [SHAPE-01..03, SHAPE-08..10, SHAPE-14]. All in the
 * part's local frame (x = L, y = W, z = T, origin at the body's minimum corner).
 *
 * - An **edge op** (roundover, chamfer) is a cutter: the negative of the bit's profile in the
 *   plane across the edge, extruded along it over each stop interval.
 * - **Stops**: manual offsets from each end, or automatic: the edge is left alone wherever a joint's
 *   footprint on an adjacent face comes within the cutter's size of it, plus a clearance.
 * - A **taper** is one half-space per tapered face.
 *
 * Mirrored copies share the evaluated part; the renderer reflects it, so their shaping mirrors.
 */

import type {
  EdgeName,
  EdgeOpType,
  FaceName,
  ShapingOp,
  StopSpec,
  Units,
  Vec2,
  Vec3,
} from "../model/types.ts";
import { flattenCurve } from "./curves/curves.ts";
import type { Polygon2D } from "./kernel/interface.ts";
import { segmentsFor } from "./parts/blank.ts";

/** Overlap past the faces so cutters never meet a coplanar face. */
const SKIN = 0.01;
const AXIS = { L: 0, W: 1, T: 2 } as const;

type NoId<T> = T extends unknown ? Omit<T, "id"> : never;
export type EdgeOp = NoId<Extract<ShapingOp, { type: EdgeOpType }>>;
export type RaisedPanelOp = NoId<Extract<ShapingOp, { type: "raisedPanel" }>>;
export type TaperOp = NoId<Extract<ShapingOp, { type: "taper" }>>;
export type ArcOp = NoId<Extract<ShapingOp, { type: "arc" }>>;

/**
 * An arc's cutter [SHAPE-07]: the outline between the curve and its face, in the part's L × W
 * plane (counter-clockwise), reaching a skin past the face. Extruded through the thickness.
 */
export function arcOutline(size: Vec3, op: ArcOp, chordError: number): Polygon2D {
  const pts = flattenCurve(op.curve, chordError);
  const W = size[1];
  if (pts.length < 2) throw new Error("The arc needs at least two points.");
  if (Math.max(...pts.map((p) => p[1])) >= W - 1e-6)
    throw new Error("The arc would cut the part in two.");
  const first = pts[0] as Vec2;
  const last = pts[pts.length - 1] as Vec2;
  const poly: [number, number][] = [
    ...pts.map((p) => [p[0], p[1]] as [number, number]),
    [last[0], -SKIN],
    [first[0], -SKIN],
  ];
  const local = poly.map(([x, y]) => [x, op.face === "W-" ? y : W - y] as [number, number]);
  if (polygonArea(local) < 0) local.reverse();
  if (Math.abs(polygonArea(local)) < 1e-9) throw new Error("The arc doesn't cut anything.");
  return local;
}

export const SHAPING_SKIN = SKIN;

/** Where a mating part sits on a face of this part (local box, flat on the face). */
export interface Footprint {
  face: FaceName;
  min: Vec3;
  max: Vec3;
}

export interface EdgeFrame {
  /** The two face axes and their signs; the axis the edge runs along. */
  i: 0 | 1 | 2;
  si: 1 | -1;
  j: 0 | 1 | 2;
  sj: 1 | -1;
  along: 0 | 1 | 2;
  faces: [FaceName, FaceName];
}

export function edgeFrame(edge: EdgeName): EdgeFrame {
  const a = edge.slice(0, 2) as FaceName;
  const b = edge.slice(2, 4) as FaceName;
  const i = AXIS[a[0] as "L" | "W" | "T"];
  const j = AXIS[b[0] as "L" | "W" | "T"];
  if (i === j) throw new Error(`${edge} is not an edge`);
  const along = (3 - i - j) as 0 | 1 | 2;
  return { i, si: a[1] === "+" ? 1 : -1, j, sj: b[1] === "+" ? 1 : -1, along, faces: [a, b] };
}

/** Points on an arc about (cx, cy), from angle a0 to a1 (radians), both ends included. */
function arcPts(cx: number, cy: number, r: number, a0: number, a1: number, chordError: number) {
  const n = Math.max(
    2,
    Math.ceil((Math.abs(a1 - a0) / (2 * Math.PI)) * segmentsFor(r, chordError)),
  );
  const out: [number, number][] = [];
  for (let k = 0; k <= n; k++) {
    const t = a0 + ((a1 - a0) * k) / n;
    out.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]);
  }
  return out;
}

/** Counter-clockwise, whichever way it was drawn. */
const ccw = (p: [number, number][]): Polygon2D => (polygonArea(p) < 0 ? [...p].reverse() : p);

/**
 * The cutter's cross-section, corner at the origin, material in x ≤ 0, y ≤ 0 [SHAPE-01, 02,
 * 04, 05]. `extent` is the part's size along y (a bevel runs across all of it).
 */
export function cutterProfile(
  type: EdgeOp["type"],
  size: number,
  chordError: number,
  extent = size,
): Polygon2D {
  const s = SKIN;
  const r = size;
  const H = Math.PI / 2;
  switch (type) {
    case "chamfer":
      return [
        [s, s],
        [-r - s, s],
        [s, -r - s],
      ];
    case "bevel": {
      // From r in along x at the top to the corner at y = −extent, past both by the skin.
      const T = extent;
      return ccw([
        [s, s],
        [-r - (r * s) / T, s],
        [s, -T - (T * s) / r],
      ]);
    }
    case "cove":
      // A quarter circle about the corner.
      return ccw([[s, s], ...arcPts(0, 0, r, Math.PI, 3 * H, chordError), [s, -r]]);
    case "ogee": {
      // Roman ogee, r across and r down: a cove from the top face, then a round to the side.
      const h = r / 2;
      return ccw([
        [s, s],
        [-r, s],
        ...arcPts(-h, 0, h, Math.PI, 3 * H, chordError),
        ...arcPts(-h, -r, h, H, 0, chordError).slice(1),
        [s, -r],
      ]);
    }
    case "bead": {
      // A round of radius r with a quirk (a narrow groove r/4 wide) beside it on the top face.
      const q = r / 4;
      return ccw([
        [s, s],
        [-r - q, s],
        [-r - q, -r],
        [-r, -r],
        ...arcPts(-r, -r, r, H, 0, chordError),
        [s, -r],
      ]);
    }
    case "roundover":
      break;
  }
  // Roundover: the square minus a quarter circle centered at (−r, −r), counter-clockwise from
  // the outer corner: left along the top, down, round the arc, and up the right side.
  const n = Math.max(2, Math.round(segmentsFor(r, chordError) / 4));
  const out: [number, number][] = [
    [s, s],
    [-r, s],
  ];
  for (let k = n; k >= 0; k--) {
    const t = (k / n) * (Math.PI / 2);
    out.push([-r + r * Math.cos(t), -r + r * Math.sin(t)]);
  }
  out.push([s, -r]);
  return out;
}

/** Signed area (positive = counter-clockwise). */
export function polygonArea(p: Polygon2D): number {
  let a = 0;
  for (let k = 0; k < p.length; k++) {
    const [x0, y0] = p[k] as [number, number];
    const [x1, y1] = p[(k + 1) % p.length] as [number, number];
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
}

/**
 * The matrix (column-major) that puts a profile extruded along +z from 0 to `length` onto the
 * edge, starting at `from` along it. Kept right-handed (no reflection) by running z backwards
 * when needed.
 */
export function edgeMatrix(size: Vec3, f: EdgeFrame, from: number, length: number): number[] {
  const col = (axis: number, sign: number) => [0, 1, 2].map((k) => (k === axis ? sign : 0));
  const x = col(f.i, f.si);
  const y = col(f.j, f.sj);
  // Right-handed if (x × y) points along +along.
  const cross = [
    (x[1] ?? 0) * (y[2] ?? 0) - (x[2] ?? 0) * (y[1] ?? 0),
    (x[2] ?? 0) * (y[0] ?? 0) - (x[0] ?? 0) * (y[2] ?? 0),
    (x[0] ?? 0) * (y[1] ?? 0) - (x[1] ?? 0) * (y[0] ?? 0),
  ];
  const zs = (cross[f.along] ?? 1) > 0 ? 1 : -1;
  const z = col(f.along, zs);
  const t = [0, 0, 0];
  t[f.i] = f.si > 0 ? (size[f.i] ?? 0) : 0;
  t[f.j] = f.sj > 0 ? (size[f.j] ?? 0) : 0;
  t[f.along] = zs > 0 ? from : from + length;
  return [...x, 0, ...y, 0, ...z, 0, ...t, 1];
}

/** The intervals along the edge that the cutter runs over [SHAPE-08, SHAPE-09]. */
export function stopIntervals(
  size: Vec3,
  f: EdgeFrame,
  stops: StopSpec,
  footprints: readonly Footprint[],
  cutter: number,
): [number, number][] {
  const len = size[f.along] ?? 0;
  if (!stops.autoAtJoints) {
    const a = Math.max(0, stops.start);
    const b = len - Math.max(0, stops.end);
    return b > a ? [[a - (a <= 0 ? SKIN : 0), b + (b >= len ? SKIN : 0)]] : [];
  }
  // Blocked spans: a footprint on either face of the edge reaching within the cutter's size.
  const blocked: [number, number][] = [];
  for (const fp of footprints) {
    const onI = fp.face === f.faces[0];
    const onJ = fp.face === f.faces[1];
    if (!onI && !onJ) continue;
    // Across the face, toward the edge: the other face's axis.
    const k = onI ? f.j : f.i;
    const sk = onI ? f.sj : f.si;
    const edgeAt = sk > 0 ? (size[k] ?? 0) : 0;
    const gap = sk > 0 ? edgeAt - (fp.max[k] ?? 0) : (fp.min[k] ?? 0) - edgeAt;
    if (gap >= cutter - 1e-9) continue;
    blocked.push([
      (fp.min[f.along] ?? 0) - stops.clearance,
      (fp.max[f.along] ?? 0) + stops.clearance,
    ]);
  }
  blocked.sort((p, q) => p[0] - q[0]);
  const out: [number, number][] = [];
  let at = -SKIN;
  for (const [b0, b1] of blocked) {
    if (b0 > at + 1e-9) out.push([at, Math.min(b0, len + SKIN)]);
    at = Math.max(at, b1);
  }
  if (at < len + SKIN - 1e-9) out.push([at, len + SKIN]);
  return out.filter(([a, b]) => b - a > 1e-6);
}

/**
 * Taper planes [SHAPE-03]: for each tapered face, the half-space (normal, offset) to keep. The
 * face slopes from its full position at `startOffset` (from `startFrom`) to the end size at the
 * far end. Two opposite faces split the reduction.
 */
export function taperPlanes(size: Vec3, op: TaperOp): { normal: Vec3; offset: number }[] {
  const [len, w, t] = size;
  const out: { normal: Vec3; offset: number }[] = [];
  const s0 = op.startFrom === "L-" ? op.startOffset : len - op.startOffset;
  const s1 = op.startFrom === "L-" ? len : 0;
  const run = s1 - s0;
  if (Math.abs(run) < 1e-9) return out;
  for (const face of op.faces) {
    const k = face[0] === "W" ? 1 : 2;
    const full = k === 1 ? w : t;
    const end = (k === 1 ? op.endSize.w : op.endSize.t) ?? full;
    const both = op.faces.includes(`${face[0]}${face[1] === "+" ? "-" : "+"}` as TaperFace);
    const drop = (full - end) / (both ? 2 : 1);
    if (drop <= 1e-9) continue;
    // In the (x, c) plane, c along axis k: the face line runs from (s0, c0) to (s1, c0 ∓ drop).
    const plus = face[1] === "+";
    const c0 = plus ? full : 0;
    const c1 = plus ? full - drop : drop;
    // Inward normal (toward the material): perpendicular to the line, pointing to −k for "+".
    const dx = s1 - s0;
    const dc = c1 - c0;
    let nx = dc;
    let nc = -dx;
    // Point the normal at the part's middle.
    const mid = full / 2;
    if (nx * ((s0 + s1) / 2 - s0) + nc * (mid - c0) < 0) {
      nx = -nx;
      nc = -nc;
    }
    const l = Math.hypot(nx, nc);
    nx /= l;
    nc /= l;
    const normal: Vec3 = k === 1 ? [nx, nc, 0] : [nx, 0, nc];
    out.push({ normal, offset: nx * s0 + nc * c0 });
  }
  return out;
}

type TaperFace = "W-" | "W+" | "T-" | "T+";

/**
 * The cutter size: pinned, or auto (1/4″ or 6 mm, down to a router bit), never more than the
 * smaller of the two faces it cuts into.
 */
export function edgeOpSize(op: EdgeOp, size: Vec3, chordError: number): number {
  const inch = chordError < 0.01;
  const pinned = "value" in op.params.size ? Number(op.params.size.value) : undefined;
  let worst = Infinity;
  let across = Infinity;
  for (const edge of op.edges) {
    const f = edgeFrame(edge);
    worst = Math.min(worst, size[f.i] ?? 0, size[f.j] ?? 0);
    across = Math.min(across, size[f.j] ?? 0);
  }
  if (op.type === "bevel") {
    // 15° off square across the full extent, by default; at most halfway across the first face.
    const r =
      pinned ??
      Math.round((across * Math.tan(Math.PI / 12)) / (inch ? 1 / 32 : 0.5)) * (inch ? 1 / 32 : 0.5);
    if (!(r > 0)) throw new Error("The bevel must come in some way.");
    return r;
  }
  // An ogee is the bit's full size; the others are radii up to half the smaller face.
  const auto = Math.min(inch ? 0.25 : 6, op.type === "ogee" ? worst : worst / 2);
  const r = pinned ?? auto;
  if (!(r > 0)) throw new Error("The shaping size must be greater than zero.");
  if (r > worst + 1e-9) throw new Error("The shaping is bigger than the part.");
  return r;
}

// ---- Raised panels [SHAPE-06] -------------------------------------------------------------------

export interface RaisedPanelSizes {
  bevel: number;
  edge: number;
  shoulder: number;
}

/** The raised panel's sizes: pinned, or the rules (1 1/2″ fall, 1/4″ edge, 1/16″ shoulder). */
export function raisedPanelSizes(size: Vec3, op: RaisedPanelOp, units: Units): RaisedPanelSizes {
  const inch = units === "in";
  const [L, W, T] = size;
  const val = (p: { auto: true } | { value: unknown }, d: number) =>
    "value" in p && typeof p.value === "number" ? p.value : d;
  const bevel = val(op.params.bevel, Math.min(inch ? 1.5 : 38, Math.min(L, W) / 4));
  const edge = val(op.params.edge, Math.min(inch ? 0.25 : 6, T / 2));
  const shoulder = val(op.params.shoulder, Math.min(inch ? 0.0625 : 1.5, (T - edge) / 4));
  if (!(bevel > 0) || bevel * 2 >= Math.min(L, W))
    throw new Error("The raised panel's fall is too wide for the panel.");
  if (!(edge > 0) || edge + shoulder >= T)
    throw new Error("The raised panel's edge and shoulder don't leave a field to raise.");
  return { bevel, edge, shoulder };
}

/**
 * The raised panel's cutters: along each of the four edges, everything above the fall from
 * `edge` thick at the edge to `shoulder` below the face at `bevel` in. Where two meet, the
 * lower wins, which makes the miter at the corners.
 */
export function raisedPanelCutters(
  size: Vec3,
  op: RaisedPanelOp,
  units: Units,
  chordError: number,
): { outline: Polygon2D; matrix: number[]; length: number }[] {
  const { bevel: B, edge: te, shoulder: sh } = raisedPanelSizes(size, op, units);
  const T = size[2];
  const s = SKIN;
  const rise = T - sh - te;
  // The fall, from (0, te) to (B, T − sh): straight, or concave (steep at the field).
  const fall: [number, number][] = [];
  if (op.style === "cove") {
    const n = Math.max(4, Math.round(segmentsFor(Math.max(B, rise), chordError) / 4));
    for (let k = 0; k <= n; k++) {
      const t = (k / n) * (Math.PI / 2);
      fall.push([B * Math.sin(t), te + rise * (1 - Math.cos(t))]);
    }
  } else fall.push([0, te], [B, T - sh]);
  const outline = ccw([[-s, te], ...fall, [B, T + s], [-s, T + s]]);
  const out: { outline: Polygon2D; matrix: number[]; length: number }[] = [];
  const up = op.face === "T+" ? 1 : -1;
  for (const face of ["L-", "L+", "W-", "W+"] as const) {
    const k = face[0] === "L" ? 0 : 1;
    const sign = face[1] === "-" ? 1 : -1; // inward
    const along = 1 - k;
    const len = size[along] ?? 0;
    const eu = [0, 0, 0];
    eu[k] = sign;
    const eh = [0, 0, up];
    // Right-handed: ew = eu × eh.
    const ew = [
      (eu[1] ?? 0) * (eh[2] ?? 0) - (eu[2] ?? 0) * (eh[1] ?? 0),
      (eu[2] ?? 0) * (eh[0] ?? 0) - (eu[0] ?? 0) * (eh[2] ?? 0),
      (eu[0] ?? 0) * (eh[1] ?? 0) - (eu[1] ?? 0) * (eh[0] ?? 0),
    ];
    const t = [0, 0, 0];
    t[k] = sign > 0 ? 0 : (size[k] ?? 0);
    t[2] = up > 0 ? 0 : T;
    // Start the extrusion a skin before the edge's start, whichever way ew runs.
    t[along] = (ew[along] ?? 1) > 0 ? -s : len + s;
    out.push({ outline, matrix: [...eu, 0, ...eh, 0, ...ew, 0, ...t, 1], length: len + 2 * s });
  }
  return out;
}

// ---- Outline [JOIN-T22] -------------------------------------------------------------------------

/** Twice the signed area of a polygon (positive: counter-clockwise). */
const area2 = (pts: readonly Vec2[]) =>
  pts.reduce((s, p, i) => {
    const q = pts[(i + 1) % pts.length] as Vec2;
    return s + p[0] * q[1] - q[0] * p[1];
  }, 0);

/** Three or more corners, every turn the same way, enclosing some area. */
export function isConvexOutline(pts: readonly Vec2[]): boolean {
  if (pts.length < 3) return false;
  const a = area2(pts);
  if (!(Math.abs(a) > 1e-12)) return false;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i] as Vec2;
    const q = pts[(i + 1) % pts.length] as Vec2;
    const r = pts[(i + 2) % pts.length] as Vec2;
    const turn = (q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]);
    if (turn * a < -1e-12) return false;
  }
  return true;
}

/**
 * What an outline takes away from an L × W × T blank: outside each side, a slab out past the
 * blank, as outlines in the L–W plane to extrude along T from −SKIN to T + SKIN.
 */
export function outlineCutters(points: readonly Vec2[], size: Vec3): Vec2[][] {
  const pts = area2(points) >= 0 ? [...points] : [...points].reverse();
  const big = 2 * (size[0] + size[1]) + 1;
  const out: Vec2[][] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i] as Vec2;
    const q = pts[(i + 1) % pts.length] as Vec2;
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 1e-12) continue;
    const d: Vec2 = [(q[0] - p[0]) / len, (q[1] - p[1]) / len];
    const n: Vec2 = [d[1], -d[0]]; // outward, for a counter-clockwise outline
    const a: Vec2 = [p[0] - d[0] * big, p[1] - d[1] * big];
    const b: Vec2 = [q[0] + d[0] * big, q[1] + d[1] * big];
    out.push([
      a,
      [a[0] + n[0] * big, a[1] + n[1] * big],
      [b[0] + n[0] * big, b[1] + n[1] * big],
      b,
    ] as Vec2[]);
  }
  return out;
}
