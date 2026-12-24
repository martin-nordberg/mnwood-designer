/**
 * Contact detection and the joint frame (design §7.5) [JOIN-01]. Two parts are in contact when a
 * face of each is flush with the other's and facing it, with some area in common. Phase 1 joints
 * need the parts square to each other: every axis of one along an axis of the other.
 *
 * The **joint frame** has `n` pointing into the host, and `u`, `v` along the other two host axes
 * (so along the guest's two cross axes). Frame coordinates are (u, v, n); the contact rectangle is
 * u ∈ [0, U], v ∈ [0, V] at n = 0, the host lies on n ≥ 0 and the guest on n ≤ 0.
 */

import { Matrix4, Vector3 } from "three";
import { localBox, worldMatrix } from "../model/transforms.ts";
import type { FaceName, InstId, Model, PartDefinition, Vec3 } from "../model/types.ts";
import { eps } from "../model/units.ts";

const AXIS = "LWT";

export interface Extent {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

export interface Contact {
  hostFace: FaceName;
  guestFace: FaceName;
  /** The contact rectangle's size along u and v. */
  size: { u: number; v: number };
  /** The host's face and the guest's cross-section, in frame coordinates. */
  host: Extent & { depth: number; def: PartDefinition };
  guest: Extent & { depth: number; def: PartDefinition };
  /** Host-local axis index of u, v and n. */
  hostAxes: { u: 0 | 1 | 2; v: 0 | 1 | 2; n: 0 | 1 | 2 };
  /** Guest-local axis index of u, v and n. */
  guestAxes: { u: 0 | 1 | 2; v: 0 | 1 | 2; n: 0 | 1 | 2 };
  /** Frame → host local, frame → guest local, frame → world. */
  toHost: Matrix4;
  toGuest: Matrix4;
  toWorld: Matrix4;
  /**
   * The guest's body already runs into the host (a panel in a mitered frame's groove): it
   * gets nothing added, only the host is cut.
   */
  inset?: true;
}

export type ContactResult = { ok: true; contact: Contact } | { ok: false; reason: string };

/** Each column of a rotation matrix along ±an axis: the index, or -1. */
function axisOf(v: Vector3, tol = 1e-6): { index: 0 | 1 | 2; sign: 1 | -1 } | undefined {
  const a = [v.x, v.y, v.z];
  const len = v.length();
  for (let i = 0; i < 3; i++)
    if (Math.abs(Math.abs(a[i] as number) - len) < tol * Math.max(1, len))
      return { index: i as 0 | 1 | 2, sign: (a[i] as number) > 0 ? 1 : -1 };
  return undefined;
}

/** Corners of a box under `m`, as an AABB. */
export function boxUnder(m: Matrix4, min: Vec3, max: Vec3): { min: Vec3; max: Vec3 } {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  const v = new Vector3();
  for (let i = 0; i < 8; i++) {
    v.set(i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]).applyMatrix4(
      m,
    );
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k] as number, v.getComponent(k));
      hi[k] = Math.max(hi[k] as number, v.getComponent(k));
    }
  }
  const r = (x: number) => Math.round(x * 1e9) / 1e9 + 0;
  return { min: lo.map(r) as unknown as Vec3, max: hi.map(r) as unknown as Vec3 };
}

/**
 * The contact between `host` and `guest`, if they touch face to face. With `faces`, only that
 * pair of faces counts (a stored joint keeps its faces).
 */
export function findContact(
  model: Model,
  host: InstId,
  guest: InstId,
  faces?: { host: FaceName; guest: FaceName },
): ContactResult {
  const hi = model.instances[host];
  const gi = model.instances[guest];
  const hd = hi && model.definitions[hi.defId];
  const gd = gi && model.definitions[gi.defId];
  if (!hd || !gd) return { ok: false, reason: "The part is missing." };
  if (host === guest) return { ok: false, reason: "A part can't be joined to itself." };
  const tol = eps(model.settings.units);
  const hw = worldMatrix(model, host);
  const g2h = hw.clone().invert().multiply(worldMatrix(model, guest));
  // Square to each other?
  const cols = [0, 1, 2].map((i) => axisOf(new Vector3().setFromMatrixColumn(g2h, i)));
  if (cols.some((c) => !c)) return { ok: false, reason: "The parts must be square to each other." };
  const gAxisOfHost = [0, 0, 0] as (0 | 1 | 2)[];
  cols.forEach((c, j) => {
    if (c) gAxisOfHost[c.index] = j as 0 | 1 | 2;
  });
  const hb = localBox(hd);
  const gl = localBox(gd);
  const h = { min: hb.min.toArray() as Vec3, max: hb.max.toArray() as Vec3 };
  const g = boxUnder(g2h, gl.min.toArray() as Vec3, gl.max.toArray() as Vec3);

  type Cand = { k: 0 | 1 | 2; side: 1 | -1; area: number };
  const cands: Cand[] = [];
  for (const k of [0, 1, 2] as const) {
    const others = ([0, 1, 2] as const).filter((x) => x !== k);
    const over = others.map((o) => Math.min(h.max[o], g.max[o]) - Math.max(h.min[o], g.min[o]));
    if (over.some((x) => x <= tol)) continue;
    const area = (over[0] as number) * (over[1] as number);
    if (Math.abs(g.min[k] - h.max[k]) <= tol) cands.push({ k, side: 1, area });
    if (Math.abs(g.max[k] - h.min[k]) <= tol) cands.push({ k, side: -1, area });
  }
  const want = faces?.host;
  const pick = cands
    .filter((c) => !want || `${AXIS[c.k]}${c.side > 0 ? "+" : "-"}` === want)
    .sort((a, b) => b.area - a.area)[0];
  if (!pick)
    return {
      ok: false,
      reason:
        cands.length || faces
          ? "The parts no longer touch at the joint's faces."
          : "The parts don't touch face to face.",
    };
  const { k, side } = pick;
  const [ku, kv] = ([0, 1, 2] as const).filter((x) => x !== k) as [0 | 1 | 2, 0 | 1 | 2];
  const origin = new Vector3();
  origin.setComponent(k, side > 0 ? h.max[k] : h.min[k]);
  origin.setComponent(ku, Math.max(h.min[ku], g.min[ku]));
  origin.setComponent(kv, Math.max(h.min[kv], g.min[kv]));
  const eu = new Vector3().setComponent(ku, 1);
  const ev = new Vector3().setComponent(kv, 1);
  const en = new Vector3().setComponent(k, -side);
  const toHost = new Matrix4().makeBasis(eu, ev, en).setPosition(origin);
  const toGuest = g2h.clone().invert().multiply(toHost);
  const ext = (b: { min: Vec3; max: Vec3 }) => ({
    u0: b.min[ku] - origin.getComponent(ku),
    u1: b.max[ku] - origin.getComponent(ku),
    v0: b.min[kv] - origin.getComponent(kv),
    v1: b.max[kv] - origin.getComponent(kv),
  });
  // The guest face whose outward normal is n.
  const gn = gAxisOfHost[k] as 0 | 1 | 2;
  const gSign = (cols[gn]?.sign ?? 1) * -side;
  const guestFace = `${AXIS[gn]}${gSign > 0 ? "+" : "-"}` as FaceName;
  if (faces && faces.guest !== guestFace)
    return { ok: false, reason: "The parts no longer touch at the joint's faces." };
  const contact: Contact = {
    hostFace: `${AXIS[k]}${side > 0 ? "+" : "-"}` as FaceName,
    guestFace,
    size: {
      u: Math.min(h.max[ku], g.max[ku]) - origin.getComponent(ku),
      v: Math.min(h.max[kv], g.max[kv]) - origin.getComponent(kv),
    },
    host: { ...ext(h), depth: h.max[k] - h.min[k], def: hd },
    guest: { ...ext(g), depth: g.max[k] - g.min[k], def: gd },
    hostAxes: { u: ku, v: kv, n: k },
    guestAxes: { u: gAxisOfHost[ku] as 0 | 1 | 2, v: gAxisOfHost[kv] as 0 | 1 | 2, n: gn },
    toHost,
    toGuest,
    toWorld: hw.clone().multiply(toHost),
  };
  return { ok: true, contact };
}

/** A box given in frame coordinates (u, v, n), in a part's local frame. */
export function frameBox(m: Matrix4, min: Vec3, max: Vec3): { kind: "box"; min: Vec3; max: Vec3 } {
  return { kind: "box", ...boxUnder(m, min, max) };
}
