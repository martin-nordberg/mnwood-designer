/**
 * Phase 1 joint geometry (design §7.5) [JOIN-T01..T03, JOIN-T09..T11]: butt, dowel, mortise and
 * tenon (with an optional haunch), dado (through or stopped), groove and rabbet. Everything is in
 * frame coordinates (u, v, n); n ≥ 0 is inside the host. Cuts start a hair outside the host face
 * and additions a hair inside the guest, so no boolean meets a coplanar face.
 */

import type { Vec3 } from "../model/types.ts";
import {
  emptyBuild,
  type FrameBuild,
  type FramePlane,
  type FrameSolid,
  JOINT_BUILDERS,
} from "./build.ts";
import type { Contact } from "./contact.ts";
import { guestSection, roundDown } from "./params.ts";
import { atHostEdge, contactDirs } from "./registry.ts";

/** Overlap into the neighbouring part so booleans never meet a coplanar face. */
export const SKIN = 0.01;

export type Dir = "u" | "v";
const other = (d: Dir): Dir => (d === "u" ? "v" : "u");

/** A box from ranges along u, v and n. */
export function box(
  ranges: Record<Dir, [number, number]>,
  n: [number, number],
): Extract<FrameSolid, { kind: "box" }> {
  return {
    kind: "box",
    min: [ranges.u[0], ranges.v[0], n[0]] as Vec3,
    max: [ranges.u[1], ranges.v[1], n[1]] as Vec3,
  };
}
export const range = (c: Contact, who: "host" | "guest", d: Dir): [number, number] =>
  d === "u" ? [c[who].u0, c[who].u1] : [c[who].v0, c[who].v1];
export const mid = (r: [number, number]) => (r[0] + r[1]) / 2;
export const grow = (r: [number, number], by: number): [number, number] => [r[0] - by, r[1] + by];
export const clip = (a: [number, number], b: [number, number]): [number, number] => [
  Math.max(a[0], b[0]),
  Math.min(a[1], b[1]),
];
const num = (v: unknown, fallback = 0) => (typeof v === "number" ? v : fallback);

/** Which end of the long direction is the front: the one where the guest comes nearest the host's edge. */
export function frontEnd(c: Contact, d: Dir): "lo" | "hi" {
  const h = range(c, "host", d);
  const g = range(c, "guest", d);
  return g[0] - h[0] < h[1] - g[1] ? "lo" : "hi";
}

JOINT_BUILDERS.butt = () => emptyBuild();

JOINT_BUILDERS.mortiseTenon = ({ contact: c, fitClearance: k }, p) => {
  const s = guestSection(c);
  const t = num(p.thickness);
  const w = Math.min(num(p.width), s.w);
  const len = Math.min(num(p.length), c.host.depth);
  const thin = range(c, "guest", s.thin);
  const wide = range(c, "guest", s.wide);
  const tc = mid(thin) + num(p.offset);
  const tenonThin: [number, number] = [tc - t / 2, tc + t / 2];
  // Centered across the width, between equal shoulders.
  const wc = mid(wide);
  const tenonWide: [number, number] = [wc - w / 2, wc + w / 2];
  const through = len >= c.host.depth - 1e-9;
  const out: FrameBuild = emptyBuild();
  const tenon = (wr: [number, number], depth: number) =>
    box({ [s.thin]: tenonThin, [s.wide]: wr } as Record<Dir, [number, number]>, [-SKIN, depth]);
  const mortise = (wr: [number, number], depth: number) =>
    box(
      { [s.thin]: grow(tenonThin, k / 2), [s.wide]: grow(wr, k / 2) } as Record<
        Dir,
        [number, number]
      >,
      [-SKIN, depth >= c.host.depth - 1e-9 ? c.host.depth + SKIN : depth + k],
    );
  out.guest.add.push(tenon(tenonWide, len));
  out.host.cut.push(mortise(tenonWide, through ? c.host.depth : len));
  if (p.haunch === true) {
    // The haunch fills the shoulder on the side nearest the host's end (a leg's top).
    const hd = Math.min(num(p.haunchDepth), len);
    const side = frontEnd(c, s.wide);
    const hr: [number, number] =
      side === "hi" ? [tenonWide[1] - SKIN, wide[1]] : [wide[0], tenonWide[0] + SKIN];
    out.guest.add.push(tenon(hr, hd));
    out.host.cut.push(mortise(hr, hd));
  }
  return out;
};

/** A frame vector with `x` along u or v and `n` along the normal. */
const vec = (d: Dir, x: number, n: number): Vec3 => (d === "u" ? [x, 0, n] : [0, x, n]);

/**
 * Planes that chamfer the four end edges of a block ending at n = `end`, `c` back from each
 * edge, over `thin` and `wide` ranges.
 */
function endChamfers(dirs: [Dir, [number, number]][], end: number, c: number): FramePlane[] {
  if (!(c > 0)) return [];
  const r = Math.SQRT1_2;
  return dirs.flatMap(([d, [a, b]]) => [
    { normal: vec(d, -r, -r), offset: -(b + end - c) * r },
    { normal: vec(d, r, -r), offset: (a - end + c) * r },
  ]);
}

/**
 * Through mortise and tenon [JOIN-T04]: the tenon passes through the host and stands proud of
 * the far face, its end edges chamfered. Wedged, the mortise flares toward the far face and the
 * tenon spreads to fill it; the wedges are listed as loose items.
 */
JOINT_BUILDERS.throughMortiseTenon = ({ contact: c, fitClearance: k, units }, p) => {
  const s = guestSection(c);
  const t = num(p.thickness);
  const w = Math.min(num(p.width), s.w);
  const D = c.host.depth;
  const proud = Math.max(0, num(p.proud));
  const end = D + proud;
  const thin = range(c, "guest", s.thin);
  const tc = mid(thin) + num(p.offset);
  const tThin: [number, number] = [tc - t / 2, tc + t / 2];
  const wc = mid(range(c, "guest", s.wide));
  const tWide: [number, number] = [wc - w / 2, wc + w / 2];
  const wedged = p.wedges === true;
  const flare = wedged ? Math.max(0, num(p.flare)) : 0;
  const chamfer = Math.min(Math.max(0, num(p.chamfer)), proud, t / 2, w / 2);
  const out = emptyBuild();
  const ranges = (thinR: [number, number], wideR: [number, number]) =>
    ({ [s.thin]: thinR, [s.wide]: wideR }) as Record<Dir, [number, number]>;
  /** The wide end planes of a flare from `wr` at n = 0 to `wr` ± flare at n = D. */
  const flarePlanes = (wr: [number, number]): FramePlane[] => {
    const len = Math.hypot(1, flare / D);
    return [
      { normal: vec(s.wide, -1 / len, flare / D / len), offset: -wr[1] / len },
      { normal: vec(s.wide, 1 / len, flare / D / len), offset: wr[0] / len },
    ];
  };
  const exitWide: [number, number] = [tWide[0] - flare, tWide[1] + flare];
  if (flare > 0) {
    out.guest.add.push({
      ...box(ranges(tThin, exitWide), [-SKIN, D]),
      planes: flarePlanes(tWide),
    });
    out.guest.add.push({
      ...box(ranges(tThin, exitWide), [D - SKIN, end]),
      planes: endChamfers(
        [
          [s.thin, tThin],
          [s.wide, exitWide],
        ],
        end,
        chamfer,
      ),
    });
    const cw = grow(tWide, k / 2);
    out.host.cut.push({
      ...box(ranges(grow(tThin, k / 2), [cw[0] - flare, cw[1] + flare]), [-SKIN, D + SKIN]),
      planes: flarePlanes(cw),
    });
    const n = Math.max(1, Math.round(num(p.wedgeCount, 1)));
    const inch = units === "in";
    out.derived.push(
      ...Array.from({ length: n }, () => ({
        kind: "wedge" as const,
        length: roundDown(D * 0.75 + proud, units),
        width: t,
        thickness: Math.max(inch ? 0.125 : 3, (2 * flare) / n + (inch ? 0.0625 : 1.5)),
      })),
    );
  } else {
    out.guest.add.push({
      ...box(ranges(tThin, tWide), [-SKIN, end]),
      planes: endChamfers(
        [
          [s.thin, tThin],
          [s.wide, tWide],
        ],
        end,
        chamfer,
      ),
    });
    out.host.cut.push(box(ranges(grow(tThin, k / 2), grow(tWide, k / 2)), [-SKIN, D + SKIN]));
  }
  return out;
};

/**
 * Loose tenon [JOIN-T05]: a slot mortise in each part, with round ends as a Domino-style cutter
 * leaves them, half the tenon's length deep in each; the tenons are separate pieces, listed in
 * the cut list [JOIN-13]. Several are spread evenly across the guest's width.
 */
JOINT_BUILDERS.looseTenon = ({ contact: c, fitClearance: k }, p) => {
  const s = guestSection(c);
  const t = num(p.thickness);
  const n = Math.max(1, Math.round(num(p.count, 1)));
  const len = num(p.length);
  const thin = range(c, "guest", s.thin);
  const wide = range(c, "guest", s.wide);
  const w = Math.min(num(p.width), (wide[1] - wide[0]) / n);
  const into = Math.min(len / 2, c.host.depth);
  const back = Math.min(len - into, c.guest.depth);
  const r = (t + k) / 2;
  const out = emptyBuild();
  const slot = (at: number, n0: number, n1: number): FrameSolid[] => {
    const straight = Math.max(0, w + k - 2 * r);
    const wr: [number, number] = [at - straight / 2, at + straight / 2];
    const tr = grow([mid(thin), mid(thin)], r);
    const end = (x: number): FrameSolid =>
      s.thin === "u"
        ? { kind: "cylinder", u: mid(thin), v: x, radius: r, n0, n1 }
        : { kind: "cylinder", u: x, v: mid(thin), radius: r, n0, n1 };
    const pieces: FrameSolid[] = [end(wr[0]), end(wr[1])];
    if (straight > 0)
      pieces.push(box({ [s.thin]: tr, [s.wide]: wr } as Record<Dir, [number, number]>, [n0, n1]));
    return pieces;
  };
  for (let i = 0; i < n; i++) {
    const at = wide[0] + ((i + 0.5) * (wide[1] - wide[0])) / n;
    out.host.cut.push(...slot(at, -SKIN, into + k));
    out.guest.cut.push(...slot(at, -(back + k), SKIN));
    out.derived.push({ kind: "looseTenon", length: len, width: w, thickness: t });
  }
  return out;
};

JOINT_BUILDERS.dowel = ({ contact: c, fitClearance: k }, p) => {
  const s = guestSection(c);
  const d = num(p.diameter);
  const n = Math.max(1, Math.round(num(p.count, 1)));
  const len = num(p.length);
  const into = Math.min(len / 2, c.host.depth);
  const back = Math.min(len - into, c.guest.depth);
  const thin = range(c, "guest", s.thin);
  const wide = range(c, "guest", s.wide);
  const out = emptyBuild();
  for (let i = 0; i < n; i++) {
    const at = wide[0] + ((i + 0.5) * (wide[1] - wide[0])) / n;
    const uv = s.thin === "u" ? { u: mid(thin), v: at } : { u: at, v: mid(thin) };
    out.host.cut.push({ kind: "cylinder", ...uv, radius: d / 2, n0: -SKIN, n1: into + k });
    out.guest.cut.push({ kind: "cylinder", ...uv, radius: d / 2, n0: -(back + k), n1: SKIN });
    out.derived.push({ kind: "dowel", diameter: d, length: len });
  }
  return out;
};

/**
 * A channel across the host's face along `long`, `width` wide at `across` (a dado, groove or
 * rabbet), and the guest's tongue filling it.
 */
export function channel(
  c: Contact,
  k: number,
  long: Dir,
  across: [number, number],
  depth: number,
  stopped?: { stop: number },
  /** The tongue stops this far short of the channel's bottom (a panel's room to move). */
  gap = 0,
): FrameBuild {
  const short = other(long);
  const hostLong = range(c, "host", long);
  let cutLong: [number, number] = grow(hostLong, SKIN);
  if (stopped) {
    const end = frontEnd(c, long);
    cutLong =
      end === "lo"
        ? [hostLong[0] + stopped.stop, cutLong[1]]
        : [cutLong[0], hostLong[1] - stopped.stop];
  }
  const d = Math.min(depth, c.host.depth);
  const out = emptyBuild();
  out.host.cut.push(
    box({ [long]: cutLong, [short]: grow(across, k / 2) } as Record<Dir, [number, number]>, [
      -SKIN,
      d + k,
    ]),
  );
  const tongueAcross = clip(across, range(c, "guest", short));
  const tongueLong = clip(range(c, "guest", long), cutLong);
  if (!c.inset && tongueAcross[1] > tongueAcross[0] && tongueLong[1] > tongueLong[0])
    out.guest.add.push(
      box({ [long]: tongueLong, [short]: tongueAcross } as Record<Dir, [number, number]>, [
        -SKIN,
        Math.max(0, d - gap),
      ]),
    );
  return out;
}

export const centered = (c: Contact, short: Dir, width: number): [number, number] => {
  const m = mid(range(c, "guest", short));
  return [m - width / 2, m + width / 2];
};

JOINT_BUILDERS.dado = ({ contact: c, fitClearance: k }, p) => {
  const { long, short } = contactDirs(c);
  return channel(
    c,
    k,
    long,
    centered(c, short, num(p.width)),
    num(p.depth),
    p.stopped === true ? { stop: num(p.stop) } : undefined,
  );
};

JOINT_BUILDERS.groove = ({ contact: c, fitClearance: k }, p) => {
  const { long, short } = contactDirs(c);
  const w = num(p.width);
  // In a frame, the groove is centered on the frame member; the panel sits where it fits.
  const m = mid(range(c, "host", short));
  const across: [number, number] =
    p.centerOnHost === true ? [m - w / 2, m + w / 2] : centered(c, short, w);
  return channel(c, k, long, across, num(p.depth), undefined, Math.max(0, num(p.gap)));
};

JOINT_BUILDERS.rabbet = ({ contact: c, fitClearance: k, units }, p) => {
  const tol = units === "in" ? 0.001 : 0.025;
  const dirs = contactDirs(c);
  // The edge the guest is flush with: across the short direction if it's there, else the long.
  const edgeDir: Dir = atHostEdge(c, dirs.short, tol) ? dirs.short : dirs.long;
  const h = range(c, "host", edgeDir);
  const g = range(c, "guest", edgeDir);
  const w = num(p.width);
  const across: [number, number] =
    Math.abs(g[1] - h[1]) <= Math.abs(g[0] - h[0])
      ? [h[1] - w, h[1] + SKIN]
      : [h[0] - SKIN, h[0] + w];
  return channel(c, k, other(edgeDir), across, num(p.depth));
};

import "./dovetail.ts"; // registers the dovetail builders
import "./miter.ts"; // and the splined miter
