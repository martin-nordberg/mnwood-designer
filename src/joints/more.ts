/**
 * Phase 3 joints (design §7.5) [JOIN-T12..T18, JOIN-T20, JOIN-T21, JOIN-T23, JOIN-T24]: miters
 * at any angle, laps (half, cross, end and mitered), bridles, box joints, tongue and groove,
 * sliding dovetails, biscuits, the locking rabbet, drawbored and tusk tenons. All in frame
 * coordinates (u, v, n), n ≥ 0 inside the host, as in `types.ts`.
 */

import { type Matrix4, Vector3 } from "three";
import { localBox } from "../model/transforms.ts";
import type { PartDefinition, Units, Vec3 } from "../model/types.ts";
import { emptyBuild, type FramePlane, JOINT_BUILDERS } from "./build.ts";
import type { Contact } from "./contact.ts";
import { outerSide, vec } from "./dovetail.ts";
import { guestSection, type ParamValues, roundDown } from "./params.ts";
import { atHostEdge, contactDirs } from "./registry.ts";
import {
  box,
  centered,
  channel,
  clip,
  type Dir,
  frontEnd,
  grow,
  mid,
  range,
  SKIN,
} from "./types.ts";

const num = (v: unknown, fallback = 0) => (typeof v === "number" ? v : fallback);
const r9 = (x: number) => Math.round(x * 1e9) / 1e9 + 0;
type R = [number, number];
const ranges = (s: { thin: Dir; wide: Dir }, thin: R, wide: R) =>
  ({ [s.thin]: thin, [s.wide]: wide }) as Record<Dir, R>;

/** A plane given in a part's local frame (n · x ≥ offset), in frame coordinates. */
function framePlane(toLocal: Matrix4, n: Vec3, offset: number): FramePlane {
  const e = toLocal.elements;
  // Rᵀ n, with R the rotation columns of `toLocal`.
  const col = (j: number) => new Vector3(e[j * 4] ?? 0, e[j * 4 + 1] ?? 0, e[j * 4 + 2] ?? 0);
  const nv = new Vector3(...n);
  const t = new Vector3(e[12] ?? 0, e[13] ?? 0, e[14] ?? 0);
  return {
    normal: [col(0).dot(nv), col(1).dot(nv), col(2).dot(nv)].map(r9) as unknown as Vec3,
    offset: r9(offset - nv.dot(t)),
  };
}

const unit = (k: number, s = 1): Vec3 => [k === 0 ? s : 0, k === 1 ? s : 0, k === 2 ? s : 0];

// ---- Miter at any angle [JOIN-T12] -------------------------------------------------------------

/**
 * Each part keeps its side of the miter plane (n = 0). A part that stops short of the miter
 * gains its strip up to it (a corner modeled as a butt); one that runs past is cut back.
 */
JOINT_BUILDERS.miter = ({ contact: c }) => {
  const out = emptyBuild();
  const big = 4 * (c.size.v + c.host.depth + c.guest.depth + c.size.u) + 1;
  const all = { min: [-big, -big, -big] as Vec3, max: [big, big, big] as Vec3 };
  out.host.cut.push({ kind: "box", ...all, planes: [{ normal: [0, 0, -1], offset: 0 }] });
  out.guest.cut.push({ kind: "box", ...all, planes: [{ normal: [0, 0, 1], offset: 0 }] });
  const reach: { host?: number; guest?: number } = {};
  for (const role of ["host", "guest"] as const) {
    const def: PartDefinition = c[role].def;
    const m = role === "host" ? c.toHost : c.toGuest;
    const b = localBox(def);
    const lo = b.min.toArray();
    const hi = b.max.toArray();
    const face = role === "host" ? c.hostFace : c.guestFace;
    const s = face === "L+" ? 1 : -1;
    const end = s > 0 ? (hi[0] ?? 0) : (lo[0] ?? 0);
    // The outside corner (v = size.v, n = 0) along the part's length.
    const outer = new Vector3(0, c.size.v, 0).applyMatrix4(m).x;
    const short = s * (outer - end);
    if (short <= 1e-6) continue;
    reach[role] = r9(short);
    const keep = role === "host" ? 1 : -1; // its side of the miter: n ≥ 0 for the host
    const planes: FramePlane[] = [{ normal: [0, 0, keep], offset: 0 }];
    for (const k of [1, 2]) {
      planes.push(framePlane(m, unit(k), lo[k] ?? 0));
      planes.push(framePlane(m, unit(k, -1), -(hi[k] ?? 0)));
    }
    planes.push(framePlane(m, unit(0, s), s * end - SKIN));
    out[role].add.push({ kind: "box", ...all, planes });
  }
  out.reach = reach;
  return out;
};

// ---- Laps [JOIN-T13, JOIN-T24] -----------------------------------------------------------------

/** The crossing grown past each side: by a skin at the part's own edge, else by the clearance. */
function lapSpan(c: Contact, who: "host" | "guest", d: Dir, k: number, tol: number): R {
  const size = d === "u" ? c.size.u : c.size.v;
  const [p0, p1] = range(c, who, d);
  return [
    Math.abs(p0) <= tol ? -SKIN : -k / 2,
    Math.abs(p1 - size) <= tol ? size + SKIN : size + k / 2,
  ];
}

export function lapDefaults(c: Contact): ParamValues {
  return { depth: c.host.depth / 2 };
}

/** Half lap, cross lap or end lap, by where the parts cross: the host gives up its face side. */
JOINT_BUILDERS.halfLap = ({ contact: c, fitClearance: k, units }, p) => {
  const tol = units === "in" ? 0.001 : 0.025;
  const D = c.host.depth;
  const d = Math.min(Math.max(0, num(p.depth, D / 2)), D);
  const out = emptyBuild();
  const span = (who: "host" | "guest") => ({
    u: lapSpan(c, who, "u", k, tol),
    v: lapSpan(c, who, "v", k, tol),
  });
  out.host.cut.push(box(span("host"), [-SKIN, d]));
  out.guest.cut.push(box(span("guest"), [d, D + SKIN]));
  return out;
};

/** Where both parts end at the crossing: the outside corner, in (u, v); or why it isn't one. */
export function lapCorner(c: Contact, tol: number): { outer: R; inner: R } | string {
  const corner = (who: "host" | "guest"): { d: Dir; at: number } | undefined => {
    const axes = who === "host" ? c.hostAxes : c.guestAxes;
    const d: Dir = axes.u === 0 ? "u" : "v";
    const size = d === "u" ? c.size.u : c.size.v;
    const [p0, p1] = range(c, who, d);
    if (Math.abs(p1 - size) <= tol) return { d, at: size };
    if (Math.abs(p0) <= tol) return { d, at: 0 };
    return undefined;
  };
  const h = corner("host");
  const g = corner("guest");
  if (!h || !g || h.d === g.d)
    return "A mitered half lap is at an outside corner: both parts must end where they cross.";
  const at = (d: Dir) => (h.d === d ? h.at : (g as { at: number }).at);
  const outer: R = [at("u"), at("v")];
  const inner: R = [outer[0] > 0 ? 0 : c.size.u, outer[1] > 0 ? 0 : c.size.v];
  return { outer, inner };
}

/**
 * Mitered half lap [JOIN-T24]: an end lap whose face side is split along the miter, so the
 * corner shows a miter in front and a lap behind. The host keeps the whole back of the lap.
 */
JOINT_BUILDERS.miteredHalfLap = ({ contact: c, fitClearance: k, units }, p) => {
  const tol = units === "in" ? 0.001 : 0.025;
  const corner = lapCorner(c, tol);
  if (typeof corner === "string") throw new Error(corner);
  const D = c.host.depth;
  const d = Math.min(Math.max(0, num(p.depth, D / 2)), D);
  const { outer, inner } = corner;
  const dir: R = [outer[0] - inner[0], outer[1] - inner[1]];
  const len = Math.hypot(dir[0], dir[1]);
  let nrm: R = [-dir[1] / len, dir[0] / len];
  // The host's side: toward its body, away from the crossing along its length.
  const hd: Dir = c.hostAxes.u === 0 ? "u" : "v";
  const hr = range(c, "host", hd);
  const hostMid: R = hd === "u" ? [mid(hr), c.size.v / 2] : [c.size.u / 2, mid(hr)];
  if ((hostMid[0] - inner[0]) * nrm[0] + (hostMid[1] - inner[1]) * nrm[1] < 0)
    nrm = [-nrm[0], -nrm[1]];
  const off = inner[0] * nrm[0] + inner[1] * nrm[1];
  const hostSide: FramePlane = { normal: [nrm[0], nrm[1], 0], offset: off };
  const guestSide: FramePlane = { normal: [-nrm[0], -nrm[1], 0], offset: -off };
  const span = (who: "host" | "guest") => ({
    u: lapSpan(c, who, "u", k, tol),
    v: lapSpan(c, who, "v", k, tol),
  });
  const out = emptyBuild();
  out.host.cut.push({ ...box(span("host"), [-SKIN, d]), planes: [guestSide] });
  out.guest.cut.push({ ...box(span("guest"), [-SKIN, d]), planes: [hostSide] });
  out.guest.cut.push(box(span("guest"), [d, D + SKIN]));
  return out;
};

// ---- Bridle [JOIN-T14] -------------------------------------------------------------------------

/**
 * At a corner (the guest flush with the host's end), an open mortise (a slot) in the host's end
 * and a full-width tenon on the guest. Elsewhere, a T-bridle: the guest's end is forked around
 * the host, which is notched on both faces to the fork's opening.
 */
JOINT_BUILDERS.bridle = ({ contact: c, fitClearance: k, units }, p) => {
  const tol = units === "in" ? 0.001 : 0.025;
  const s = guestSection(c);
  const D = c.host.depth;
  const thin = range(c, "guest", s.thin);
  const wide = range(c, "guest", s.wide);
  const t = Math.min(num(p.thickness), s.t);
  const tc = mid(thin) + num(p.offset);
  const core: R = [tc - t / 2, tc + t / 2];
  const out = emptyBuild();
  if (atHostEdge(c, s.wide, tol)) {
    const h = range(c, "host", s.wide);
    const open: R = [
      Math.abs(wide[0] - h[0]) <= tol ? wide[0] - SKIN : wide[0] - k / 2,
      Math.abs(wide[1] - h[1]) <= tol ? wide[1] + SKIN : wide[1] + k / 2,
    ];
    out.guest.add.push(box(ranges(s, core, wide), [-SKIN, D]));
    out.host.cut.push(box(ranges(s, grow(core, k / 2), open), [-SKIN, D + SKIN]));
  } else {
    const h = range(c, "host", s.thin);
    for (const [g, cut] of [
      [
        [thin[0], core[0]],
        [h[0] - SKIN, core[0] + k / 2],
      ],
      [
        [core[1], thin[1]],
        [core[1] - k / 2, h[1] + SKIN],
      ],
    ] as [R, R][]) {
      if (g[1] - g[0] <= tol) continue;
      out.guest.add.push(box(ranges(s, g, wide), [-SKIN, D]));
      out.host.cut.push(box(ranges(s, cut, grow(wide, k / 2)), [-SKIN, D + SKIN]));
    }
  }
  return out;
};

// ---- Box (finger) joint [JOIN-T15] -------------------------------------------------------------

export function boxJointDefaults(c: Contact, units: Units): ParamValues {
  const s = guestSection(c);
  const D = c.host.depth;
  let count = Math.max(1, Math.round(s.w / Math.max(D, units === "in" ? 0.25 : 6)));
  if (count % 2 === 0) count += count * D < s.w ? 1 : -1;
  count = Math.max(1, count);
  return { count, width: s.w / count };
}

/**
 * Fingers of `width` across the guest's end from one edge (the last takes what's left); the
 * guest keeps the first and every other one, which pass through the host's sockets.
 */
JOINT_BUILDERS.boxJoint = ({ contact: c, fitClearance: k, units }, p) => {
  const tol = units === "in" ? 0.001 : 0.025;
  const s = guestSection(c);
  const D = c.host.depth;
  const [w0, w1] = range(c, "guest", s.wide);
  const n = Math.max(1, Math.round(num(p.count, 1)));
  const fw = Math.max(1e-3, num(p.width, (w1 - w0) / n));
  const thin = range(c, "guest", s.thin);
  const outer = outerSide(c, tol);
  const cutThin: R = [thin[0] - (outer === "lo" ? SKIN : 0), thin[1] + (outer === "hi" ? SKIN : 0)];
  const out = emptyBuild();
  for (let i = 0; i < n; i += 2) {
    const a = w0 + i * fw;
    if (a >= w1 - tol) break;
    const b = i === n - 1 ? w1 : Math.min(w1, a + fw);
    out.guest.add.push(box(ranges(s, thin, [a, b]), [-SKIN, D]));
    const cw: R = [a <= w0 + tol ? a - SKIN : a - k / 2, b >= w1 - tol ? b + SKIN : b + k / 2];
    out.host.cut.push(box(ranges(s, cutThin, cw), [-SKIN, D + SKIN]));
  }
  return out;
};

// ---- Tongue and groove [JOIN-T16] --------------------------------------------------------------

JOINT_BUILDERS.tongueGroove = ({ contact: c, fitClearance: k }, p) => {
  const { long, short } = contactDirs(c);
  const across = centered(c, short, num(p.thickness));
  const off = num(p.offset);
  return channel(c, k, long, [across[0] + off, across[1] + off], num(p.depth));
};

// ---- Sliding dovetail [JOIN-T17] ---------------------------------------------------------------

/**
 * A dovetail-shaped dado (or groove): `width` at the host's face, flaring by depth ÷ slope on
 * each side. Tapered, it narrows by `taper` from its open end to its far end; stopped, it stops
 * short of the front.
 */
JOINT_BUILDERS.slidingDovetail = ({ contact: c, fitClearance: k }, p) => {
  const { long, short } = contactDirs(c);
  const d = Math.min(Math.max(0, num(p.depth)), c.host.depth);
  const w = Math.max(0, num(p.width));
  const slope = Math.max(1, num(p.slope, 4));
  const flare = d / slope;
  const m = mid(range(c, "guest", short));
  const hostLong = range(c, "host", long);
  let cutLong: R = grow(hostLong, SKIN);
  const front = frontEnd(c, long);
  if (p.stopped === true)
    cutLong =
      front === "lo"
        ? [hostLong[0] + num(p.stop), cutLong[1]]
        : [cutLong[0], hostLong[1] - num(p.stop)];
  const taper = p.tapered === true ? Math.max(0, num(p.taper)) : 0;
  // A side at `x0 + flare·(n/d)` across, narrowing by taper/2 per side from the open end.
  const L = hostLong[1] - hostLong[0];
  const openAt = front === "lo" ? hostLong[1] : hostLong[0]; // slid in from the back
  const sides = (grow0: number): FramePlane[] => {
    const out: FramePlane[] = [];
    for (const sgn of [-1, 1]) {
      // Points kept: sgn·(x − m) ≤ w/2 + grow0 + flare·n/d − (taper/2)·|l − openAt|/L
      const bn = flare / Math.max(d, 1e-9);
      const bl = taper / 2 / Math.max(L, 1e-9);
      const lSign = openAt === hostLong[0] ? 1 : -1; // distance from the open end grows along lSign
      // −sgn·x + bn·n − bl·lSign·l ≥ −(w/2 + grow0) − sgn·m − bl·lSign·openAt
      const nrm: Vec3 = [0, 0, 0];
      const set = (dir: Dir | "n", v: number) => {
        const i = dir === "u" ? 0 : dir === "v" ? 1 : 2;
        nrm[i] = (nrm[i] ?? 0) + v;
      };
      set(short, -sgn);
      set("n", bn);
      set(long, -bl * lSign);
      const len = Math.hypot(nrm[0], nrm[1], nrm[2]);
      out.push({
        normal: nrm.map((x) => r9(x / len)) as unknown as Vec3,
        offset: r9((-(w / 2 + grow0) - sgn * m - bl * lSign * openAt) / len),
      });
    }
    return out;
  };
  const half = w / 2 + flare + 2 * SKIN;
  const out = emptyBuild();
  out.host.cut.push({
    ...box({ [long]: cutLong, [short]: [m - half - k, m + half + k] } as Record<Dir, R>, [
      -SKIN,
      d + k,
    ]),
    planes: sides(k / 2),
  });
  const tongueLong = clip(range(c, "guest", long), cutLong);
  out.guest.add.push({
    ...box({ [long]: tongueLong, [short]: [m - half, m + half] } as Record<Dir, R>, [-SKIN, d]),
    planes: sides(0),
  });
  return out;
};

// ---- Biscuits [JOIN-T18] -----------------------------------------------------------------------

/** Biscuit sizes, in mm: length, width and thickness. */
export const BISCUITS: Record<number, [number, number, number]> = {
  0: [47, 15, 4],
  10: [53, 19, 4],
  20: [56, 24, 4],
};
export const biscuitSize = (n: number) =>
  ([0, 10, 20] as const).reduce((a, b) => (Math.abs(b - n) < Math.abs(a - n) ? b : a), 20);

export function biscuitDefaults(c: Contact, units: Units): ParamValues {
  const s = guestSection(c);
  const mm = units === "mm" ? s.w : s.w * 25.4;
  const size = mm >= 70 ? 20 : mm >= 62 ? 10 : 0;
  return { size, count: Math.max(1, Math.round(mm / 200)) };
}

/** Slots across the joint, a biscuit in each; slots are drawn square-ended. */
JOINT_BUILDERS.biscuit = ({ contact: c, fitClearance: k, units }, p) => {
  const s = guestSection(c);
  const size = biscuitSize(num(p.size, 20));
  const f = units === "mm" ? 1 : 1 / 25.4;
  const [bl, bw, bt] = (BISCUITS[size] ?? [56, 24, 4]).map((x) => x * f) as [
    number,
    number,
    number,
  ];
  const slotLen = bl + 3 * f;
  const into = bw / 2 + 1 * f;
  const n = Math.max(1, Math.round(num(p.count, 1)));
  const thin = range(c, "guest", s.thin);
  const tc = mid(thin);
  const [w0, w1] = range(c, "guest", s.wide);
  const out = emptyBuild();
  for (let i = 0; i < n; i++) {
    const at = w0 + ((i + 0.5) * (w1 - w0)) / n;
    const r = ranges(
      s,
      [tc - bt / 2 - k / 2, tc + bt / 2 + k / 2],
      [at - slotLen / 2, at + slotLen / 2],
    );
    out.host.cut.push(box(r, [-SKIN, Math.min(into, c.host.depth)]));
    out.guest.cut.push(box(r, [-Math.min(into, c.guest.depth), SKIN]));
    out.derived.push({ kind: "biscuit", length: bl, width: bw, thickness: bt });
  }
  return out;
};

// ---- Locking rabbet (rabbet and dado) [JOIN-T20] -----------------------------------------------

/**
 * The guest's end is rabbeted to a tongue on its inside face, which sits in a dado in the host;
 * the host's end covers the guest's end grain (drawer fronts and sides).
 */
JOINT_BUILDERS.lockingRabbet = ({ contact: c, fitClearance: k }, p) => {
  const s = guestSection(c);
  const thin = range(c, "guest", s.thin);
  const tt = Math.min(Math.max(0, num(p.tongue)), s.t);
  // The outside is toward the host's nearer end.
  const outside = frontEnd(c, s.thin);
  const across: R = outside === "lo" ? [thin[1] - tt, thin[1]] : [thin[0], thin[0] + tt];
  return channel(c, k, s.wide, across, num(p.depth));
};

// ---- Drawbored mortise and tenon [JOIN-T21] ----------------------------------------------------

/**
 * A mortise and tenon pegged across the host: the hole in the tenon is offset toward the
 * shoulder, so the peg draws the joint tight.
 */
JOINT_BUILDERS.drawbore = (ctx, p) => {
  const c = ctx.contact;
  const out = (JOINT_BUILDERS.mortiseTenon ?? emptyBuild)(ctx, p);
  const s = guestSection(c);
  const len = Math.min(num(p.length), c.host.depth);
  const w = Math.min(num(p.width), s.w);
  const wc = mid(range(c, "guest", s.wide));
  const tc = mid(range(c, "guest", s.thin)) + num(p.offset);
  const t = num(p.thickness);
  const r = num(p.pegDiameter) / 2;
  const inset = Math.min(Math.max(r, num(p.pegInset)), len - r);
  const draw = Math.max(0, num(p.drawOffset));
  const h = range(c, "host", s.thin);
  const n = Math.max(1, Math.round(num(p.pegs, 1)));
  const at = (thinX: number, wideX: number, nX: number): Vec3 => {
    const v = vec(s.thin, thinX, nX);
    v[s.wide === "u" ? 0 : 1] = wideX;
    return v;
  };
  for (let i = 0; i < n; i++) {
    const wx = wc - w / 2 + ((i + 0.5) * w) / n;
    out.host.cut.push({
      kind: "rod",
      from: at(h[0] - SKIN, wx, inset),
      to: at(h[1] + SKIN, wx, inset),
      radius: r,
    });
    out.guest.cut.push({
      kind: "rod",
      from: at(tc - t / 2 - SKIN, wx, inset - draw),
      to: at(tc + t / 2 + SKIN, wx, inset - draw),
      radius: r,
    });
    out.derived.push({ kind: "peg", diameter: 2 * r, length: roundDown(h[1] - h[0], ctx.units) });
  }
  return out;
};

// ---- Tusk (keyed) tenon [JOIN-T23] -------------------------------------------------------------

/**
 * A through tenon standing well proud of the host, locked by a tapered key through a mortise in
 * the tenon just outside the host's far face (set a hair inside it, so the key draws the
 * shoulders tight).
 */
JOINT_BUILDERS.tuskTenon = (ctx, p) => {
  const c = ctx.contact;
  const out = (JOINT_BUILDERS.throughMortiseTenon ?? emptyBuild)(ctx, {
    ...p,
    wedges: false,
    chamfer: 0,
  });
  const s = guestSection(c);
  const D = c.host.depth;
  const t = num(p.thickness);
  const tc = mid(range(c, "guest", s.thin)) + num(p.offset);
  const wc = mid(range(c, "guest", s.wide));
  const kw = num(p.keyWidth);
  const kt = num(p.keyThickness);
  const slope = Math.max(1, num(p.keySlope, 8));
  const draw = ctx.units === "in" ? 1 / 32 : 1;
  const thinR: R = [tc - t / 2 - SKIN, tc + t / 2 + SKIN];
  const n0 = D - draw;
  const n1 = n0 + kt;
  // The key's outer face slopes along its length (across the tenon's thickness).
  const k = 1 / slope;
  const len = Math.hypot(1, k);
  const taper: FramePlane = {
    normal: vec(s.thin, -k / len, -1 / len),
    offset: -(n1 + k * thinR[0]) / len,
  };
  out.guest.cut.push({
    ...box(ranges(s, thinR, [wc - kw / 2, wc + kw / 2]), [n0, n1]),
    planes: [taper],
  });
  const stick = ctx.units === "in" ? 1.5 : 38;
  out.derived.push({
    kind: "tenonKey",
    length: roundDown(t + 2 * stick, ctx.units),
    width: kw,
    thickness: kt,
  });
  return out;
};

// ---- Cope and stick [JOIN-T22] ------------------------------------------------------------------

/**
 * A 2-D outline in (across, n) as convex prisms along `long`: a fan of triangles from its first
 * point (which must see the whole outline), each a box cut down by its three sides.
 */
function fanPrisms(pts: [number, number][], across: Dir, long: R): ReturnType<typeof box>[] {
  const area = pts.reduce((s, p, i) => {
    const q = pts[(i + 1) % pts.length] as [number, number];
    return s + p[0] * q[1] - q[0] * p[1];
  }, 0);
  // Counter-clockwise, keeping the apex first.
  const ccw = area >= 0 ? pts : [pts[0] as [number, number], ...pts.slice(1).reverse()];
  const out: ReturnType<typeof box>[] = [];
  const a = ccw[0] as [number, number];
  for (let i = 1; i + 1 < ccw.length; i++) {
    const tri = [a, ccw[i] as [number, number], ccw[i + 1] as [number, number]];
    const [p1, p2] = [tri[1] as [number, number], tri[2] as [number, number]];
    if (Math.abs((p1[0] - a[0]) * (p2[1] - a[1]) - (p1[1] - a[1]) * (p2[0] - a[0])) < 1e-12)
      continue;
    const xs = tri.map((p) => p[0]);
    const ns = tri.map((p) => p[1]);
    const b = box(
      { [across]: [Math.min(...xs), Math.max(...xs)], [other(across)]: long } as Record<Dir, R>,
      [Math.min(...ns), Math.max(...ns)],
    );
    b.planes = tri.map((p, j) => {
      const q = tri[(j + 1) % 3] as [number, number];
      // Inside is to the left of p → q: normal (−dy, dx).
      const nx = -(q[1] - p[1]);
      const nn = q[0] - p[0];
      const len = Math.hypot(nx, nn) || 1;
      const normal = (across === "u" ? [nx / len, 0, nn / len] : [0, nx / len, nn / len]).map(
        r9,
      ) as unknown as Vec3;
      return { normal, offset: r9((nx * p[0] + nn * p[1]) / len) };
    });
    out.push(b);
  }
  return out;
}

const other = (d: Dir): Dir => (d === "u" ? "v" : "u");

/**
 * The sticking's outline in (in from the front face, n): an ovolo (a quarter round) or a
 * chamfer, `r` each way, from the corner where the edge meets the front.
 */
export function stickingOutline(r: number, chamfered: boolean, chordError: number, s: number) {
  const pts: [number, number][] = [
    [-s, -s],
    [r, -s],
  ];
  if (chamfered) pts.push([-s, r + s]);
  else {
    pts.push([r, 0]);
    const steps = Math.max(
      4,
      Math.min(32, Math.ceil(Math.PI / 2 / Math.acos(Math.max(0, 1 - chordError / r)))),
    );
    for (let i = 1; i < steps; i++) {
      const t = (3 * Math.PI) / 2 - (i / steps) * (Math.PI / 2); // 270° → 180°, about (r, r)
      pts.push([r + r * Math.cos(t), r + r * Math.sin(t)]);
    }
    pts.push([0, r], [-s, r]);
  }
  return pts;
}

/**
 * Cope and stick: the stile (host) is sticked along its edge, a profile on the front corner
 * and a groove for the panel, both right along its length. The rail (guest) ends at the
 * stile's edge, coped to fill the profile, with a stub tenon in the groove.
 */
JOINT_BUILDERS.copeStick = ({ contact: c, fitClearance: k, units }, p) => {
  const { long, short } = contactDirs(c);
  const r = Math.max(0, num(p.profile));
  const w = Math.max(0, num(p.grooveWidth));
  const d = Math.min(Math.max(0, num(p.grooveDepth)), c.host.depth);
  const [h0, h1] = range(c, "host", short);
  // The front: the host's T+ (or T−, sticked from the back), along `short`.
  const frontHi = (c.hostAxes[short] === 2 ? 1 : -1) * (p.back === true ? -1 : 1) > 0;
  const front = frontHi ? h1 : h0;
  const inward = frontHi ? -1 : 1;
  const m = (h0 + h1) / 2;
  const out = emptyBuild();
  const hostLong = grow(range(c, "host", long), SKIN);
  const guestLong = range(c, "guest", long);
  // Profile: (in, n) → (across, n).
  const place = (pts: [number, number][]) =>
    pts.map(([x, n]) => [front + inward * x, n] as [number, number]);
  const chamfered = p.chamfered === true;
  const ce = units === "in" ? 0.002 : 0.05;
  if (r > 0) {
    out.host.cut.push(
      ...fanPrisms(place(stickingOutline(r, chamfered, ce, SKIN)), short, hostLong),
    );
    // The cope: the guest fills what the sticking took, up to its own front face.
    const fill = stickingOutline(r, chamfered, ce, SKIN).map(
      ([x, n]) => [Math.max(0, x), n] as [number, number],
    );
    out.guest.add.push(...fanPrisms(place(fill), short, guestLong));
  }
  if (w > 0 && d > 0) {
    out.host.cut.push(
      box(ranges({ thin: short, wide: long }, [m - w / 2 - k / 2, m + w / 2 + k / 2], hostLong), [
        -SKIN,
        d + k,
      ]),
    );
    out.guest.add.push(
      box(ranges({ thin: short, wide: long }, [m - w / 2, m + w / 2], guestLong), [-SKIN, d]),
    );
  }
  out.reach = { guest: Math.max(d, r) };
  return out;
};
