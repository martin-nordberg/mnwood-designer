/**
 * Dovetails (design §7.5) [JOIN-T06, JOIN-T07a, JOIN-T07b]. The guest is the tails board: its end
 * meets the host (the pins board). In frame coordinates the tail profile lies in the plane of the
 * guest's width ("wide") and n, and runs through the guest's thickness ("thin").
 *
 * Layout, measured where the tails are widest (their ends, n = L): a half pin at each edge, then
 * tails and full pins alternating. Tails narrow toward the baseline (n = 0) by L ÷ slope on each
 * side; the slope is 1:8 in hardwood (and sheet goods), 1:6 in softwood.
 */

import { species } from "../data/index.ts";
import type { PartDefinition, Units, Vec3 } from "../model/types.ts";
import {
  emptyBuild,
  type FrameBuild,
  type FramePlane,
  type FrameSolid,
  JOINT_BUILDERS,
} from "./build.ts";
import type { Contact } from "./contact.ts";
import { guestSection, type JointCtx, type ParamValues, roundDown } from "./params.ts";

type Dir = "u" | "v";
const SKIN = 0.01;

export interface DovetailLayout {
  /** Each tail's span across the width at its wide end (n = L). */
  tails: [number, number][];
  /** How much each side of a tail moves in from the wide end to the baseline: L ÷ slope. */
  taper: number;
}

/** The slope for the tails board's material: 1 in 8 for hardwood and sheet goods, 1 in 6 for softwood. */
export function dovetailSlope(def: PartDefinition): number {
  return def.material.kind === "species" && species(def.material.id)?.group === "softwood" ? 6 : 8;
}

/**
 * Lay out `count` tails across [w0, w1] for tails `length` long. Returns fewer tails if `count`
 * won't fit (a tail must stay wider than a pin at its baseline), none if even one won't.
 */
export function layoutDovetails(
  w0: number,
  w1: number,
  length: number,
  opts: { count: number; slope: number; halfPin: number; pin: number },
): DovetailLayout {
  const W = w1 - w0;
  const taper = length / Math.max(1, opts.slope);
  for (let n = Math.max(1, Math.round(opts.count)); n >= 1; n--) {
    const tw = (W - 2 * opts.halfPin - (n - 1) * opts.pin) / n;
    if (!(tw - 2 * taper > Math.min(opts.pin, opts.halfPin) * 0.5)) continue;
    const tails: [number, number][] = [];
    let x = w0 + opts.halfPin;
    for (let i = 0; i < n; i++) {
      tails.push([x, x + tw]);
      x += tw + opts.pin;
    }
    return { tails, taper };
  }
  return { tails: [], taper };
}

/** Rule-of-thumb parameters, from the two parts [JOIN-02]. */
export function dovetailDefaults(c: Contact, units: Units, withLap: boolean): ParamValues {
  const s = guestSection(c);
  const D = c.host.depth;
  const inch = units === "in";
  const halfPin = roundDown(Math.max(D / 2, inch ? 0.25 : 6), units);
  const pin = roundDown(Math.max(D / 3, inch ? 0.1875 : 5), units);
  const count = Math.max(1, Math.round((s.w - 2 * halfPin) / (2.5 * D)));
  return {
    count,
    slope: dovetailSlope(c.guest.def),
    halfPin,
    pin,
    ...(withLap ? { lap: roundDown(Math.max(D / 3, inch ? 0.125 : 3), units) } : {}),
  };
}

const num = (v: unknown, fallback = 0) => (typeof v === "number" ? v : fallback);
export const rng = (c: Contact, who: "host" | "guest", d: Dir): [number, number] =>
  d === "u" ? [c[who].u0, c[who].u1] : [c[who].v0, c[who].v1];
export const vec = (d: Dir, x: number, n: number): Vec3 => (d === "u" ? [x, 0, n] : [0, x, n]);

/** The side of the guest's thickness that's flush with the host's edge (the outside of the corner). */
export function outerSide(c: Contact, tol: number): "lo" | "hi" | undefined {
  const s = guestSection(c);
  const g = rng(c, "guest", s.thin);
  const h = rng(c, "host", s.thin);
  if (Math.abs(g[1] - h[1]) <= tol) return "hi";
  if (Math.abs(g[0] - h[0]) <= tol) return "lo";
  return undefined;
}

/** A tail: a box across `thin`, cut to a trapezoid in (wide, n) from the baseline to `length`. */
function tail(
  s: { thin: Dir; wide: Dir },
  thin: [number, number],
  span: [number, number],
  taper: number,
  length: number,
  n: [number, number],
  grow = 0,
  extra: FramePlane[] = [],
): FrameSolid {
  const a = span[0] - grow;
  const b = span[1] + grow;
  const k = taper / Math.max(length, 1e-9); // the side's run per unit of n
  const len = Math.hypot(1, k);
  return {
    kind: "box",
    ...boxRanges(s, thin, [a, b], n),
    planes: [
      { normal: vec(s.wide, 1 / len, k / len), offset: (a + taper) / len },
      { normal: vec(s.wide, -1 / len, k / len), offset: (-b + taper) / len },
      ...extra,
    ],
  };
}

export function boxRanges(
  s: { thin: Dir; wide: Dir },
  thin: [number, number],
  wide: [number, number],
  n: [number, number],
): { min: Vec3; max: Vec3 } {
  const r = { [s.thin]: thin, [s.wide]: wide } as Record<Dir, [number, number]>;
  return { min: [r.u[0], r.v[0], n[0]], max: [r.u[1], r.v[1], n[1]] };
}

/**
 * Miter an outside corner: the guest gains the corner triangle up to the miter, which runs from
 * the inside corner (the guest's inner face at n = 0) to the outside corner (its outer face at
 * n = D), and the host loses it. The plane's normal points to the guest's side.
 */
export function cornerMiter(
  c: Contact,
  k: number,
  out: FrameBuild,
  tol: number,
): { plane: FramePlane; side: "lo" | "hi" } {
  const s = guestSection(c);
  const D = c.host.depth;
  const side = outerSide(c, tol) ?? "hi";
  const wide = rng(c, "guest", s.wide);
  const thin = rng(c, "guest", s.thin);
  const [x0, x1] = thin;
  const dx = x1 - x0;
  const len = Math.hypot(D, dx);
  const plane: FramePlane =
    side === "hi"
      ? { normal: vec(s.thin, D / len, -dx / len), offset: (D * x0) / len }
      : { normal: vec(s.thin, -D / len, -dx / len), offset: (-D * x1) / len };
  out.guest.add.push({ kind: "box", ...boxRanges(s, thin, wide, [-SKIN, D]), planes: [plane] });
  out.host.cut.push({
    kind: "box",
    ...boxRanges(s, thin, [wide[0] - SKIN, wide[1] + SKIN], [-SKIN, D + SKIN]),
    planes: [{ normal: plane.normal, offset: plane.offset - k / 2 }],
  });
  return { plane, side };
}

type Kind = "through" | "halfBlind" | "secretMitered";

function buildDovetail(
  kind: Kind,
  { contact: c, fitClearance: k, units }: JointCtx,
  p: ParamValues,
): FrameBuild {
  const s = guestSection(c);
  const D = c.host.depth;
  const tol = units === "in" ? 0.001 : 0.025;
  const lap = kind === "through" ? 0 : Math.min(Math.max(0, num(p.lap)), D * 0.9);
  const L = D - lap;
  const wide = rng(c, "guest", s.wide);
  const thinAll = rng(c, "guest", s.thin);
  const layout = layoutDovetails(wide[0], wide[1], L, {
    count: num(p.count, 1),
    slope: num(p.slope, 8),
    halfPin: num(p.halfPin),
    pin: num(p.pin),
  });
  const out = emptyBuild();
  let thin = thinAll;
  let miter: FramePlane | undefined;
  if (kind === "secretMitered") {
    const m = cornerMiter(c, k, out, tol);
    miter = m.plane;
    const [x0, x1] = thinAll;
    // The tails stay a lap in from the guest's outer face too, hidden behind the miter.
    thin = m.side === "hi" ? [x0, x1 - lap] : [x0 + lap, x1];
  }
  // Tails and their sockets; inside a secret miter only the host's side of it counts.
  const hostSide: FramePlane[] = miter
    ? [{ normal: miter.normal.map((x) => -x) as Vec3, offset: -miter.offset }]
    : [];
  for (const span of layout.tails) {
    out.guest.add.push(tail(s, thin, span, layout.taper, L, [-SKIN, L], 0, hostSide));
    const end = kind === "through" ? D + SKIN : L + k;
    // Sockets open onto the host's end past the outer face (no coplanar faces there); never past
    // the inner face, which is inside the host.
    const outer = outerSide(c, tol);
    const cutThin: [number, number] =
      kind === "secretMitered"
        ? thin
        : [thin[0] - (outer === "lo" ? SKIN : 0), thin[1] + (outer === "hi" ? SKIN : 0)];
    out.host.cut.push(tail(s, cutThin, span, layout.taper, L, [-SKIN, end], k / 2, hostSide));
  }
  return out;
}

JOINT_BUILDERS.throughDovetail = (ctx, p) => buildDovetail("through", ctx, p);
JOINT_BUILDERS.halfBlindDovetail = (ctx, p) => buildDovetail("halfBlind", ctx, p);
JOINT_BUILDERS.secretMiteredDovetail = (ctx, p) => buildDovetail("secretMitered", ctx, p);
