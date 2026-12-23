/**
 * The joint contribution source (design §7.3 steps 2 and 5): for an instance, what every valid
 * joint on it adds (tenons, tongues) and cuts (mortises, dadoes), in the instance's local frame,
 * and the extensions beyond its body's L- and L+ faces [§5.4, PART-13, JOIN-04]. Invalid joints
 * contribute nothing; they're reported as problems [JOIN-06].
 */

import { Vector3 } from "three";
import { materialInfo } from "../data/index.ts";
import type { ContributionSource, JointContribution, SolidSpec } from "../geometry/evaluate.ts";
import { bodySize } from "../model/transforms.ts";
import type { InstId, Joint, Model, Vec3 } from "../model/types.ts";
import {
  buildJoint,
  DERIVED_NAMES,
  type DerivedItem,
  type FrameBuild,
  type FrameSolid,
} from "./build.ts";
import { boxUnder, type Contact, frameBox } from "./contact.ts";
import { jointState } from "./state.ts";
import "./types.ts"; // registers the Phase 1 builders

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

/** How far a guest's additions reach beyond its face, when that face is an end (L- or L+). */
function extensionsOf(build: FrameBuild, c: Contact): JointContribution["extensions"] {
  if (c.guestFace !== "L-" && c.guestFace !== "L+") return [];
  let reach = 0;
  for (const s of build.guest.add)
    reach = Math.max(reach, s.kind === "box" ? s.max[2] : Math.max(s.n0, s.n1));
  return reach > 1e-9 ? [{ face: c.guestFace, length: r9(reach) }] : [];
}

export interface BuiltJoint {
  joint: Joint;
  contact: Contact;
  build: FrameBuild;
  params: Record<string, number | boolean>;
}

/** Every valid joint built, for the joints touching `instId` (or all). */
export function builtJoints(model: Model, instId?: InstId): BuiltJoint[] {
  const out: BuiltJoint[] = [];
  for (const joint of Object.values(model.joints)) {
    if (instId && joint.host.inst !== instId && joint.guest.inst !== instId) continue;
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
          extensions: role === "guest" ? extensionsOf(build, contact) : [],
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
  const size =
    d.kind === "dowel"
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
        d.kind === "dowel" || d.kind === "looseTenon"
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
  const across = (d: DerivedLine) => (d.kind === "dowel" ? d.diameter : d.width);
  return [...lines.values()].sort(
    (a, b) => a.kind.localeCompare(b.kind) || across(a) - across(b) || a.length - b.length,
  );
}
