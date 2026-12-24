/**
 * The joint contribution source (design §7.3 steps 2 and 5): for an instance, what every valid
 * joint on it adds (tenons, tongues) and cuts (mortises, dadoes), in the instance's local frame,
 * and the extensions beyond its body's L- and L+ faces [§5.4, PART-13, JOIN-04]. Invalid joints
 * contribute nothing; they're reported as problems [JOIN-06].
 */

import { Box3, type Matrix4, Vector3 } from "three";
import { materialInfo } from "../data/index.ts";
import type { ContributionSource, JointContribution, SolidSpec } from "../geometry/evaluate.ts";
import { specBounds } from "../geometry/specBounds.ts";
import { bodySize } from "../model/transforms.ts";
import type { InstId, Joint, Model, Vec3 } from "../model/types.ts";
import {
  buildJoint,
  DERIVED_NAMES,
  type DerivedItem,
  type FrameBuild,
  type FramePlane,
  type FrameSolid,
  type HardwareNeed,
  isRound,
} from "./build.ts";
import { boxUnder, type Contact, frameBox } from "./contact.ts";
import { jointState } from "./state.ts";
import "./types.ts"; // registers the Phase 1 builders
import "./more.ts"; // and the Phase 3 ones
import "./hardware.ts"; // and the hardware joints

const AXIS = ["L", "W", "T"] as const;
const r9 = (x: number) => Math.round(x * 1e9) / 1e9 + 0;

function toLocal(s: FrameSolid, c: Contact, role: "host" | "guest"): SolidSpec {
  const m = role === "host" ? c.toHost : c.toGuest;
  if (s.kind === "box") {
    let spec: SolidSpec = frameBox(m, s.min, s.max);
    // Each plane maps with the frame's rotation; the offset picks up the translation.
    const t = new Vector3().setFromMatrixPosition(m);
    for (const p of s.planes ?? []) {
      const n = new Vector3(...p.normal).transformDirection(m);
      spec = {
        kind: "trim",
        spec,
        normal: n.toArray().map(r9) as unknown as Vec3,
        offset: r9(p.offset + n.dot(t)),
      };
    }
    return spec;
  }
  if (s.kind === "rod") {
    const a = new Vector3(...s.from).applyMatrix4(m);
    const b = new Vector3(...s.to).applyMatrix4(m);
    const d = b.clone().sub(a);
    // At an angle (a pocket hole): a rod; along an axis: a plain cylinder.
    const along = Math.max(Math.abs(d.x), Math.abs(d.y), Math.abs(d.z));
    if (along < d.length() * (1 - 1e-9))
      return {
        kind: "rod",
        from: a.toArray().map(r9) as unknown as Vec3,
        to: b.toArray().map(r9) as unknown as Vec3,
        radius: s.radius,
      };
    const k = [Math.abs(d.x), Math.abs(d.y), Math.abs(d.z)].indexOf(
      Math.max(Math.abs(d.x), Math.abs(d.y), Math.abs(d.z)),
    ) as 0 | 1 | 2;
    const origin = (a.getComponent(k) <= b.getComponent(k) ? a : b)
      .toArray()
      .map(r9) as unknown as Vec3;
    return { kind: "cylinder", radius: s.radius, length: r9(d.length()), origin, axis: AXIS[k] };
  }
  const a = new Vector3(s.u, s.v, s.n0).applyMatrix4(m);
  const b = new Vector3(s.u, s.v, s.n1).applyMatrix4(m);
  const k = role === "host" ? c.hostAxes.n : c.guestAxes.n;
  const origin = (a.getComponent(k) <= b.getComponent(k) ? a : b)
    .toArray()
    .map(r9) as unknown as Vec3;
  return {
    kind: "cylinder",
    radius: s.radius,
    length: r9(Math.abs(s.n1 - s.n0)),
    origin,
    axis: AXIS[k],
  };
}

/** How far a part's additions reach beyond its face, when that face is an end (L- or L+). */
function extensionsOf(
  build: FrameBuild,
  c: Contact,
  role: "host" | "guest",
): JointContribution["extensions"] {
  const face = role === "host" ? c.hostFace : c.guestFace;
  if (face !== "L-" && face !== "L+") return [];
  let reach = build.reach?.[role] ?? 0;
  if (build.reach?.[role] === undefined && role === "guest")
    for (const s of build.guest.add)
      reach = Math.max(
        reach,
        s.kind === "box"
          ? s.max[2]
          : s.kind === "rod"
            ? -Math.min(s.from[2], s.to[2])
            : Math.max(s.n0, s.n1),
      );
  return reach > 1e-9 ? [{ face, length: r9(reach) }] : [];
}

export interface BuiltJoint {
  joint: Joint;
  contact: Contact;
  build: FrameBuild;
  params: Record<string, number | boolean>;
}

/**
 * Every valid joint built, for the joints touching `instId` (or all). Tenons that would collide
 * inside a shared host are mitered first [JOIN-10], so the other joints on those hosts are built
 * too.
 */
export function builtJoints(model: Model, instId?: InstId): BuiltJoint[] {
  const all = Object.values(model.joints);
  const touches = (j: Joint) => !instId || j.host.inst === instId || j.guest.inst === instId;
  const hosts = new Set(all.filter(touches).map((j) => j.host.inst));
  const built = buildAll(
    model,
    all.filter((j) => touches(j) || hosts.has(j.host.inst)),
  );
  miterCollidingTenons(
    built,
    model.settings.units === "in" ? 1 / 32 : 1,
    model.settings.fitClearance,
  );
  return built.filter((b) => touches(b.joint));
}

/** A box's eight corners in another frame. */
function cornersUnder(m: Matrix4, s: Extract<FrameSolid, { kind: "box" }>): Vector3[] {
  const out: Vector3[] = [];
  for (const x of [s.min[0], s.max[0]])
    for (const y of [s.min[1], s.max[1]])
      for (const z of [s.min[2], s.max[2]]) out.push(new Vector3(x, y, z).applyMatrix4(m));
  return out;
}

/** The host-local bounds of a joint's tenon boxes (its guest's additions), if any. */
function tenonBounds(b: BuiltJoint): Box3 | undefined {
  const boxes = b.build.guest.add.filter((s) => s.kind === "box");
  if (!boxes.length) return undefined;
  return new Box3().setFromPoints(boxes.flatMap((s) => cornersUnder(b.contact.toHost, s)));
}

/**
 * Colliding tenons [JOIN-10, design §7.5]: when two joints' tenons overlap inside the same host,
 * each is cut back by the plane bisecting their directions into the host, `gap` apart. In joint
 * A's frame, depth into the host is n; B's depth is a linear function of A's frame coordinates,
 * and A keeps the side where its depth is less than B's.
 */
function miterCollidingTenons(built: BuiltJoint[], gap: number, k: number): void {
  const bounds = built.map(tenonBounds);
  const planes = built.map(() => [] as FramePlane[]);
  for (let i = 0; i < built.length; i++)
    for (let j = i + 1; j < built.length; j++) {
      const a = built[i] as BuiltJoint;
      const b = built[j] as BuiltJoint;
      const ba = bounds[i];
      const bb = bounds[j];
      if (!ba || !bb || a.joint.host.inst !== b.joint.host.inst) continue;
      const overlap = ba.clone().intersect(bb);
      if (overlap.isEmpty()) continue;
      const size = overlap.getSize(new Vector3());
      if (Math.min(size.x, size.y, size.z) < 1e-6) continue;
      for (const [me, other, at] of [
        [a, b, i],
        [b, a, j],
      ] as const) {
        const m = other.contact.toHost.clone().invert().multiply(me.contact.toHost);
        const e = m.elements; // column-major: row 2 is e[2], e[6], e[10], e[14]
        const w = new Vector3(e[2] ?? 0, e[6] ?? 0, (e[10] ?? 0) - 1);
        const len = w.length();
        if (len < 1e-6) continue; // the same direction: side by side, not head on
        planes[at]?.push({
          normal: w.divideScalar(len).toArray().map(r9) as unknown as Vec3,
          offset: r9(-(e[14] ?? 0) / len + gap / 2),
        });
      }
    }
  built.forEach((b, i) => {
    const ps = planes[i];
    if (!ps?.length) return;
    const clip = (list: FrameSolid[], back: number) =>
      list.map((s) =>
        s.kind === "box"
          ? {
              ...s,
              planes: [
                ...(s.planes ?? []),
                ...ps.map((p) => ({ normal: p.normal, offset: r9(p.offset - back) })),
              ],
            }
          : s,
      );
    b.build = {
      ...b.build,
      guest: { ...b.build.guest, add: clip(b.build.guest.add, 0) },
      // The mortise stops the fit clearance short of the tenon's end, as at its bottom.
      host: { ...b.build.host, cut: clip(b.build.host.cut, k / 2) },
    };
  });
}

function buildAll(model: Model, joints: Joint[]): BuiltJoint[] {
  const out: BuiltJoint[] = [];
  for (const joint of joints) {
    const st = jointState(model, joint);
    if (!st.ok) continue;
    try {
      out.push({
        joint,
        contact: st.contact,
        build: buildJoint(joint.type, st.ctx, st.resolved.values),
        params: st.resolved.values,
      });
    } catch {
      // A builder that throws contributes nothing; the problems list reports the joint.
    }
  }
  return out;
}

export const jointContributions: ContributionSource = (model, instId) =>
  builtJoints(model, instId).flatMap(({ joint, contact, build, params }) => {
    const roles: ("host" | "guest")[] = [];
    if (joint.host.inst === instId) roles.push("host");
    if (joint.guest.inst === instId) roles.push("guest");
    return roles.map((role) => {
      const side = build[role];
      return {
        jointId: joint.id,
        contribution: {
          type: joint.type,
          role,
          params,
          add: side.add.map((s) => toLocal(s, contact, role)),
          cut: side.cut.map((s) => toLocal(s, contact, role)),
          extensions: extensionsOf(build, contact, role),
          footprint: [
            {
              face: role === "host" ? contact.hostFace : contact.guestFace,
              ...boxUnder(
                role === "host" ? contact.toHost : contact.toGuest,
                [0, 0, 0],
                [contact.size.u, contact.size.v, 0],
              ),
            },
          ],
        },
      };
    });
  });

/** Extensions beyond L- and L+ on an instance [§5.4]. */
export function extensions(model: Model, instId: InstId): { "L-": number; "L+": number } {
  const out = { "L-": 0, "L+": 0 };
  for (const { contribution } of jointContributions(model, instId))
    for (const e of contribution.extensions) out[e.face] += e.length;
  return out;
}

/** Overall length = body + extensions [§5.4, PART-13]. */
export function overallLength(model: Model, instId: InstId): number {
  const inst = model.instances[instId];
  const def = inst && model.definitions[inst.defId];
  if (!def) return 0;
  const e = extensions(model, instId);
  return bodySize(def)[0] + e["L-"] + e["L+"];
}

/**
 * Overall L × W × T: the body, the length's extensions, and whatever joints add beyond the
 * body across its width and thickness (a panel's tongues in grooves on all four edges) [§5.4].
 */
export function overallSize(model: Model, instId: InstId): Vec3 {
  const inst = model.instances[instId];
  const def = inst && model.definitions[inst.defId];
  if (!def) return [0, 0, 0];
  const body = bodySize(def);
  const lo: Vec3 = [0, 0, 0];
  const hi: Vec3 = [...body];
  for (const { contribution } of jointContributions(model, instId))
    for (const a of contribution.add) {
      const b = specBounds(a);
      for (const i of [1, 2]) {
        lo[i] = Math.min(lo[i] ?? 0, b.min[i] ?? 0);
        hi[i] = Math.max(hi[i] ?? 0, b.max[i] ?? 0);
      }
    }
  const round = (v: number) => Math.round(v * 1e6) / 1e6;
  return [
    overallLength(model, instId),
    round((hi[1] ?? 0) - (lo[1] ?? 0)),
    round((hi[2] ?? 0) - (lo[2] ?? 0)),
  ];
}

export { boxUnder };

export type DerivedLine = DerivedItem & {
  count: number;
  joints: string[];
  /** The material for wood items cut from the job's stock (wedges, splines): the guest's. */
  material?: string;
};

/** "4 dowels, 3/8 × 1 1/2" or "2 wedges, 1 1/2 × 3/4 × 1/8". */
export function derivedLabel(d: DerivedLine, fmt: (v: number) => string): string {
  const [one, many] = DERIVED_NAMES[d.kind];
  const size = isRound(d)
    ? `⌀${fmt(d.diameter)} × ${fmt(d.length)}`
    : `${fmt(d.length)} × ${fmt(d.width)} × ${fmt(d.thickness)}`;
  return `${d.count} ${d.count === 1 ? one : many}, ${size}`;
}

/** Loose items the joints call for (dowels now; loose tenons, splines, biscuits later) [JOIN-13]. */
export function derivedItems(model: Model, joints?: readonly string[]): DerivedLine[] {
  const only = joints && new Set(joints);
  const lines = new Map<string, DerivedLine>();
  for (const b of builtJoints(model)) {
    if (only && !only.has(b.joint.id)) continue;
    for (const d of b.build.derived) {
      const material =
        isRound(d) || d.kind === "looseTenon" || d.kind === "biscuit"
          ? undefined
          : materialInfo(b.contact.guest.def.material).name;
      const key = JSON.stringify([d, material]);
      const line: DerivedLine = lines.get(key) ?? {
        ...d,
        count: 0,
        joints: [],
        ...(material ? { material } : {}),
      };
      line.count++;
      if (!line.joints.includes(b.joint.id)) line.joints.push(b.joint.id);
      lines.set(key, line);
    }
  }
  const across = (d: DerivedLine) => (isRound(d) ? d.diameter : d.width);
  return [...lines.values()].sort(
    (a, b) => a.kind.localeCompare(b.kind) || across(a) - across(b) || a.length - b.length,
  );
}

/** A fastener from hardware joints, with how many [HW-02, HW-03]. */
export interface HardwareLine extends HardwareNeed {
  count: number;
  joints: string[];
}

/** The fasteners every hardware joint calls for, alike ones counted together. */
export function jointHardware(model: Model): HardwareLine[] {
  const lines = new Map<string, HardwareLine>();
  for (const b of builtJoints(model))
    for (const h of b.build.hardware ?? []) {
      const key = JSON.stringify([h.name, h.diameter ?? 0, h.length ?? 0]);
      const line = lines.get(key) ?? { ...h, count: 0, joints: [] };
      line.count++;
      if (!line.joints.includes(b.joint.id)) line.joints.push(b.joint.id);
      lines.set(key, line);
    }
  return [...lines.values()].sort(
    (a, b) =>
      a.name.localeCompare(b.name) ||
      (a.diameter ?? 0) - (b.diameter ?? 0) ||
      (a.length ?? 0) - (b.length ?? 0),
  );
}
