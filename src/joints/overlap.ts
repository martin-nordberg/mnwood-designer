/**
 * Contacts for joints whose parts don't simply touch square, face to face (design §7.5):
 *
 * - **Overlap** (laps) [JOIN-T13, JOIN-T24]: square parts whose bodies cross, flush on both
 *   faces. The frame's n runs through their common thickness from the host's face; u and v span
 *   the crossing.
 * - **Miter** (at any angle) [JOIN-T12]: two parts in one plane (an axis of each along the
 *   same line), their lengths at an angle, meeting at a corner. Each body may stop at the other
 *   or run past the corner. The frame's origin is the inside corner, u runs along the shared
 *   axis, v along the miter line to the outside corner, and n into the host's side of it.
 *
 * - **Inset** (a groove for a panel at any angle in its plane) [JOIN-T22]: the guest's body
 *   already runs into the host through one of its faces, the guest's thickness square to the
 *   host. The frame is the face's, as for parts that touch, and only the host is cut. A
 *   groove falls back to it when the parts don't touch.
 *
 * `jointContact` picks the kind a joint type needs.
 */

import { Matrix4, Vector3 } from "three";
import { localBox, worldMatrix } from "../model/transforms.ts";
import type { FaceName, InstId, JointTypeId, Model, Vec3 } from "../model/types.ts";
import { eps } from "../model/units.ts";
import { boxUnder, type Contact, type ContactResult, findContact } from "./contact.ts";

const AXIS = "LWT";
type Faces = { host: FaceName; guest: FaceName };
type Ax = 0 | 1 | 2;

/** Which contact a joint type is placed by. */
export const CONTACT_KIND: Partial<Record<JointTypeId, "overlap" | "miter">> = {
  halfLap: "overlap",
  miteredHalfLap: "overlap",
  miter: "miter",
};

/** The contact a joint of `type` between `host` and `guest` has (or why there's none). */
export function jointContact(
  type: JointTypeId,
  model: Model,
  host: InstId,
  guest: InstId,
  faces?: Faces,
): ContactResult {
  switch (CONTACT_KIND[type]) {
    case "overlap":
      return findOverlap(model, host, guest, faces);
    case "miter":
      return findMiter(model, host, guest, faces);
    default: {
      const r = findContact(model, host, guest, faces);
      if (r.ok || type !== "groove") return r;
      const inset = findInset(model, host, guest, faces);
      return inset.ok ? inset : r;
    }
  }
}

interface Pair {
  hd: Contact["host"]["def"];
  gd: Contact["guest"]["def"];
  hw: Matrix4;
  /** Guest local → host local. */
  g2h: Matrix4;
  h: { min: Vec3; max: Vec3 };
  g: { min: Vec3; max: Vec3 };
}

function pair(model: Model, host: InstId, guest: InstId): Pair | string {
  const hi = model.instances[host];
  const gi = model.instances[guest];
  const hd = hi && model.definitions[hi.defId];
  const gd = gi && model.definitions[gi.defId];
  if (!hd || !gd) return "The part is missing.";
  if (host === guest) return "A part can't be joined to itself.";
  const hw = worldMatrix(model, host);
  const g2h = hw.clone().invert().multiply(worldMatrix(model, guest));
  const hb = localBox(hd);
  const gb = localBox(gd);
  return {
    hd,
    gd,
    hw,
    g2h,
    h: { min: hb.min.toArray() as Vec3, max: hb.max.toArray() as Vec3 },
    g: { min: gb.min.toArray() as Vec3, max: gb.max.toArray() as Vec3 },
  };
}

/** The guest axis along host axis `k` (±), if any. */
function guestAxisAlong(g2h: Matrix4, k: Ax): { index: Ax; sign: 1 | -1 } | undefined {
  for (const j of [0, 1, 2] as const) {
    const c = new Vector3().setFromMatrixColumn(g2h, j).normalize();
    const x = c.getComponent(k);
    if (Math.abs(Math.abs(x) - 1) < 1e-6) return { index: j, sign: x > 0 ? 1 : -1 };
  }
  return undefined;
}

const face = (k: number, sign: number) => `${AXIS[k]}${sign > 0 ? "+" : "-"}` as FaceName;

/** Laps: square parts crossing, flush on both faces [JOIN-T13]. */
export function findOverlap(
  model: Model,
  host: InstId,
  guest: InstId,
  faces?: Faces,
): ContactResult {
  const p = pair(model, host, guest);
  if (typeof p === "string") return { ok: false, reason: p };
  const tol = eps(model.settings.units);
  const along = ([0, 1, 2] as const).map((k) => guestAxisAlong(p.g2h, k));
  if (along.some((a) => !a))
    return { ok: false, reason: "The parts must be square to each other." };
  const g = boxUnder(p.g2h, p.g.min, p.g.max);
  const lo = [0, 1, 2].map((k) => Math.max(p.h.min[k] ?? 0, g.min[k] ?? 0));
  const hi = [0, 1, 2].map((k) => Math.min(p.h.max[k] ?? 0, g.max[k] ?? 0));
  if (lo.some((x, k) => (hi[k] ?? 0) - x <= tol))
    return { ok: false, reason: "A lap needs the parts to cross: their bodies don't overlap." };
  // Through the thickness both share, flush on both faces; the thinnest such axis.
  const flush = ([0, 1, 2] as const).filter(
    (k) =>
      Math.abs(p.h.min[k] - g.min[k]) <= tol &&
      Math.abs(p.h.max[k] - g.max[k]) <= tol &&
      k !== 0 &&
      (along[k]?.index ?? 0) !== 0,
  );
  const k = flush.sort((a, b) => p.h.max[a] - p.h.min[a] - (p.h.max[b] - p.h.min[b]))[0];
  if (k === undefined)
    return {
      ok: false,
      reason: "A lap needs the parts the same thickness where they cross, flush on both faces.",
    };
  const [ku, kv] = ([0, 1, 2] as const).filter((x) => x !== k) as [Ax, Ax];
  const hostFace = face(k, 1);
  const ga = along[k] as { index: Ax; sign: 1 | -1 };
  const guestFace = face(ga.index, ga.sign);
  if (faces && (faces.host !== hostFace || faces.guest !== guestFace))
    return { ok: false, reason: "The parts no longer cross at the joint's faces." };
  const origin = new Vector3();
  origin.setComponent(ku, lo[ku] ?? 0);
  origin.setComponent(kv, lo[kv] ?? 0);
  origin.setComponent(k, p.h.max[k]);
  const toHost = new Matrix4()
    .makeBasis(
      new Vector3().setComponent(ku, 1),
      new Vector3().setComponent(kv, 1),
      new Vector3().setComponent(k, -1),
    )
    .setPosition(origin);
  const ext = (b: { min: Vec3; max: Vec3 }) => ({
    u0: b.min[ku] - origin.getComponent(ku),
    u1: b.max[ku] - origin.getComponent(ku),
    v0: b.min[kv] - origin.getComponent(kv),
    v1: b.max[kv] - origin.getComponent(kv),
  });
  return {
    ok: true,
    contact: {
      hostFace,
      guestFace,
      size: { u: (hi[ku] ?? 0) - (lo[ku] ?? 0), v: (hi[kv] ?? 0) - (lo[kv] ?? 0) },
      host: { ...ext(p.h), depth: p.h.max[k] - p.h.min[k], def: p.hd },
      guest: { ...ext(g), depth: g.max[k] - g.min[k], def: p.gd },
      hostAxes: { u: ku, v: kv, n: k },
      guestAxes: {
        u: (along[ku] as { index: Ax }).index,
        v: (along[kv] as { index: Ax }).index,
        n: ga.index,
      },
      toHost,
      toGuest: p.g2h.clone().invert().multiply(toHost),
      toWorld: p.hw.clone().multiply(toHost),
    },
  };
}

type V2 = [number, number];

/** Where lines a·x = c and b·x = d cross, in 2-D. */
function cross2(a: V2, c: number, b: V2, d: number): V2 | undefined {
  const det = a[0] * b[1] - a[1] * b[0];
  if (Math.abs(det) < 1e-9) return undefined;
  return [(c * b[1] - a[1] * d) / det, (a[0] * d - c * b[0]) / det];
}

/**
 * A miter at any angle [JOIN-T12]. Works in the host's frame, in the plane across the shared
 * axis: each part is a strip between its two long faces; the strips' crossing is a
 * parallelogram, and the miter runs along its diagonal from the inside corner to the outside.
 */
export function findMiter(model: Model, host: InstId, guest: InstId, faces?: Faces): ContactResult {
  const p = pair(model, host, guest);
  if (typeof p === "string") return { ok: false, reason: p };
  const tol = eps(model.settings.units);
  // The shared axis: a cross axis of each along the same line.
  let shared: { h: Ax; g: Ax } | undefined;
  for (const h of [1, 2] as const) {
    const a = guestAxisAlong(p.g2h, h);
    if (a && a.index !== 0) shared = { h, g: a.index };
  }
  const gl = new Vector3().setFromMatrixColumn(p.g2h, 0).normalize();
  if (!shared || Math.abs(Math.abs(gl.x) - 1) < 1e-6)
    return {
      ok: false,
      reason: "A miter needs the parts in one plane, their lengths at an angle to each other.",
    };
  const q = (3 - shared.h) as Ax; // the host's other cross axis
  const r = (3 - shared.g) as Ax; // the guest's
  // 2-D coordinates (host L, host q). The guest's local r and L are affine in them.
  const h2g = p.g2h.clone().invert();
  const e = h2g.elements;
  // Row i of h2g restricted to (x along host 0, y along host q): value = ax·x + ay·y + c.
  const row = (i: number): { a: V2; c: number } => {
    const col = (j: number) => e[j * 4 + i] ?? 0;
    const pz = (p.h.min[shared.h] + p.h.max[shared.h]) / 2; // any point along the shared axis
    const base = col(3) + col(shared.h) * pz;
    return { a: [col(0), col(q)], c: base };
  };
  const rRow = row(r);
  const lRow = row(0);
  // The four corners of the strips' crossing.
  const corners: V2[] = [];
  for (const yh of [p.h.min[q], p.h.max[q]])
    for (const rg of [p.g.min[r], p.g.max[r]]) {
      const x = cross2([0, 1], yh, rRow.a, rg - rRow.c);
      if (x) corners.push(x);
    }
  if (corners.length < 4)
    return { ok: false, reason: "A miter needs the parts' lengths at an angle to each other." };
  // Which end of each part is at the corner: the one toward the other part.
  const hMid: V2 = [(p.h.min[0] + p.h.max[0]) / 2, (p.h.min[q] + p.h.max[q]) / 2];
  const crossAt = corners.reduce<V2>((s, c) => [s[0] + c[0] / 4, s[1] + c[1] / 4], [0, 0]);
  const da = crossAt[0] >= hMid[0] ? 1 : -1;
  const gL = (x: V2) => lRow.a[0] * x[0] + lRow.a[1] * x[1] + lRow.c;
  const gMid = (p.g.min[0] + p.g.max[0]) / 2;
  const db = gL(crossAt) >= gMid ? 1 : -1;
  const score = (x: V2) => da * x[0] + db * gL(x);
  const sorted = [...corners].sort((a, b) => score(a) - score(b));
  const inner = sorted[0] as V2;
  const outer = sorted[3] as V2;
  const dir: V2 = [outer[0] - inner[0], outer[1] - inner[1]];
  const len = Math.hypot(dir[0], dir[1]);
  if (len <= tol) return { ok: false, reason: "The parts don't meet at a corner." };
  // Each part must reach the corner region: its corner end at or past the crossing's near side.
  const hostEnd = da > 0 ? p.h.max[0] : p.h.min[0];
  const nearH = Math.min(...corners.map((c) => da * c[0]));
  const guestEnd = db > 0 ? p.g.max[0] : p.g.min[0];
  const nearG = Math.min(...corners.map((c) => db * gL(c)));
  if (da * hostEnd < nearH - tol || db * guestEnd < nearG - tol)
    return { ok: false, reason: "The parts don't meet: each must reach the other at the corner." };
  const hostFace = face(0, da);
  const guestFace = face(0, db);
  if (faces && (faces.host !== hostFace || faces.guest !== guestFace))
    return { ok: false, reason: "The parts no longer meet at the joint's ends." };
  // Frame: u along the shared axis, v along the miter (inner → outer), n toward the host's body.
  const to3 = (x: V2, z: number) => {
    const v = new Vector3();
    v.setComponent(0, x[0]);
    v.setComponent(q, x[1]);
    v.setComponent(shared.h, z);
    return v;
  };
  const zLo = Math.max(p.h.min[shared.h], boxUnder(p.g2h, p.g.min, p.g.max).min[shared.h]);
  const zHi = Math.min(p.h.max[shared.h], boxUnder(p.g2h, p.g.min, p.g.max).max[shared.h]);
  const eu = new Vector3().setComponent(shared.h, 1);
  const ev = to3([dir[0] / len, dir[1] / len], 0);
  let en = to3([-dir[1] / len, dir[0] / len], 0);
  const far: V2 = [da > 0 ? p.h.min[0] : p.h.max[0], hMid[1]];
  if ((far[0] - inner[0]) * en.getComponent(0) + (far[1] - inner[1]) * en.getComponent(q) < 0)
    en = en.negate();
  const origin = to3(inner, zLo);
  const toHost = new Matrix4().makeBasis(eu, ev, en).setPosition(origin);
  const span = (lo: number, hi: number) => ({ u0: lo - zLo, u1: hi - zLo, v0: 0, v1: len });
  const gz = boxUnder(p.g2h, p.g.min, p.g.max);
  return {
    ok: true,
    contact: {
      hostFace,
      guestFace,
      size: { u: zHi - zLo, v: len },
      host: {
        ...span(p.h.min[shared.h], p.h.max[shared.h]),
        depth: p.h.max[q] - p.h.min[q],
        def: p.hd,
      },
      guest: {
        ...span(gz.min[shared.h], gz.max[shared.h]),
        depth: p.g.max[r] - p.g.min[r],
        def: p.gd,
      },
      hostAxes: { u: shared.h, v: q, n: 0 },
      guestAxes: { u: shared.g, v: r, n: 0 },
      toHost,
      toGuest: h2g.clone().multiply(toHost),
      toWorld: p.hw.clone().multiply(toHost),
    },
  };
}

/**
 * A guest whose body runs into the host through a face (a panel in the groove of a frame
 * member at any angle in the panel's plane).
 */
export function findInset(model: Model, host: InstId, guest: InstId, faces?: Faces): ContactResult {
  const p = pair(model, host, guest);
  if (typeof p === "string") return { ok: false, reason: p };
  const tol = eps(model.settings.units);
  // The guest's thickness runs along a host axis s.
  const t = guestAxisAlong(p.g2h, 0) ?? guestAxisAlong(p.g2h, 1) ?? guestAxisAlong(p.g2h, 2);
  let s: Ax | undefined;
  for (const k of [0, 1, 2] as const) {
    const a = guestAxisAlong(p.g2h, k);
    if (a?.index === 2) s = k;
  }
  if (s === undefined || !t)
    return { ok: false, reason: "The panel must lie square to the frame member's face." };
  const g = boxUnder(p.g2h, p.g.min, p.g.max);
  if (g.min[s] < p.h.min[s] - tol || g.max[s] > p.h.max[s] + tol)
    return { ok: false, reason: "The panel must lie within the member's thickness." };
  const center = new Vector3(...p.g.min)
    .add(new Vector3(...p.g.max))
    .multiplyScalar(0.5)
    .applyMatrix4(p.g2h);
  // The face the guest comes in through: its center beyond it, over the member.
  let pick: { k: Ax; side: 1 | -1 } | undefined;
  for (const k of [0, 1, 2] as const) {
    if (k === s) continue;
    const ku = (3 - k - s) as Ax;
    const over = center.getComponent(ku) > p.h.min[ku] && center.getComponent(ku) < p.h.max[ku];
    if (!over) continue;
    for (const side of [1, -1] as const) {
      const plane = side > 0 ? p.h.max[k] : p.h.min[k];
      const beyond = side * (center.getComponent(k) - plane) > tol;
      const reaches = side > 0 ? g.min[k] <= plane + tol : g.max[k] >= plane - tol;
      if (beyond && reaches) pick = { k, side };
    }
  }
  const hostFace = pick && face(pick.k, pick.side);
  if (!pick || (faces && faces.host !== hostFace))
    return { ok: false, reason: "The panel doesn't run into the member's face." };
  const { k, side } = pick;
  const ku = (3 - k - s) as Ax;
  const origin = new Vector3();
  origin.setComponent(k, side > 0 ? p.h.max[k] : p.h.min[k]);
  origin.setComponent(ku, p.h.min[ku]);
  origin.setComponent(s, p.h.min[s]);
  const eu = new Vector3().setComponent(ku, 1);
  const ev = new Vector3().setComponent(s, 1);
  const en = new Vector3().setComponent(k, -side);
  const toHost = new Matrix4().makeBasis(eu, ev, en).setPosition(origin);
  const h2g = p.g2h.clone().invert();
  // The guest's face toward the host, and its axis nearest u.
  const nG = en.clone().transformDirection(h2g);
  const uG = eu.clone().transformDirection(h2g);
  const gn = Math.abs(nG.x) >= Math.abs(nG.y) ? 0 : 1;
  const guestFace = face(gn, nG.getComponent(gn) > 0 ? 1 : -1);
  const gu = Math.abs(uG.x) >= Math.abs(uG.y) ? 0 : 1;
  const ext = (b: { min: Vec3; max: Vec3 }) => ({
    u0: b.min[ku] - origin.getComponent(ku),
    u1: b.max[ku] - origin.getComponent(ku),
    v0: b.min[s] - origin.getComponent(s),
    v1: b.max[s] - origin.getComponent(s),
  });
  const u1 = Math.min(p.h.max[ku], g.max[ku]) - Math.max(p.h.min[ku], g.min[ku]);
  return {
    ok: true,
    contact: {
      hostFace: hostFace as FaceName,
      guestFace,
      size: { u: u1, v: g.max[s] - g.min[s] },
      host: { ...ext(p.h), depth: p.h.max[k] - p.h.min[k], def: p.hd },
      guest: { ...ext(g), depth: p.g.max[gn] - p.g.min[gn], def: p.gd },
      hostAxes: { u: ku, v: s, n: k },
      guestAxes: { u: gu as Ax, v: 2, n: gn as Ax },
      toHost,
      toGuest: h2g.clone().multiply(toHost),
      toWorld: p.hw.clone().multiply(toHost),
      inset: true,
    },
  };
}

/** For builders: a host-local point of the crossing, in frame coordinates. */
export function hostToFrame(c: Contact, x: Vec3): Vec3 {
  return new Vector3(...x).applyMatrix4(c.toHost.clone().invert()).toArray() as unknown as Vec3;
}
