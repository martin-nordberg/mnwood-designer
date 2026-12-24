/**
 * What each joint type cuts and adds (design §7.5), in **frame coordinates** (u, v, n): n ≥ 0 is
 * inside the host, n ≤ 0 inside the guest. `contributions.ts` maps these into each part's local
 * frame. Phase 1F.4 fills in the types.
 */

import type { JointTypeId, Vec3 } from "../model/types.ts";
import type { JointCtx, ParamValues } from "./params.ts";

/** A half-space kept by a trim: the points x with normal · x ≥ offset (frame coordinates). */
export interface FramePlane {
  normal: Vec3;
  offset: number;
}

export type FrameSolid =
  /** A box, optionally cut down by planes into any convex shape (chamfers, dovetails). */
  | { kind: "box"; min: Vec3; max: Vec3; planes?: FramePlane[] }
  /** A cylinder along n, from n0 to n1, centered at (u, v). */
  | { kind: "cylinder"; u: number; v: number; radius: number; n0: number; n1: number }
  /** A cylinder from one point to another (a peg hole across a tenon, a pocket hole). */
  | { kind: "rod"; from: Vec3; to: Vec3; radius: number };

/**
 * Fasteners a hardware joint calls for, listed in the hardware list [HW-02, HW-03]: one entry
 * per piece. Lengths and diameters are in model units.
 */
export interface HardwareNeed {
  name: string;
  length?: number;
  diameter?: number;
}

/** Loose items a joint calls for, listed in the cut list [JOIN-13]. */
export type DerivedItem =
  | { kind: "dowel" | "peg"; diameter: number; length: number }
  | {
      kind: "wedge" | "looseTenon" | "spline" | "key" | "biscuit" | "tenonKey";
      length: number;
      width: number;
      thickness: number;
    };

export const DERIVED_NAMES: Record<DerivedItem["kind"], [string, string]> = {
  dowel: ["dowel", "dowels"],
  wedge: ["wedge", "wedges"],
  looseTenon: ["loose tenon", "loose tenons"],
  spline: ["spline", "splines"],
  key: ["spline key", "spline keys"],
  peg: ["peg", "pegs"],
  biscuit: ["biscuit", "biscuits"],
  tenonKey: ["tenon key", "tenon keys"],
};

/** Round loose items (dowels and pegs) have a diameter; the rest are blocks. */
export const isRound = (d: DerivedItem): d is Extract<DerivedItem, { diameter: number }> =>
  d.kind === "dowel" || d.kind === "peg";

export interface FrameBuild {
  host: { add: FrameSolid[]; cut: FrameSolid[] };
  guest: { add: FrameSolid[]; cut: FrameSolid[] };
  derived: DerivedItem[];
  /**
   * How far each part's additions reach beyond its joint face, when the frame's n isn't along
   * the part's length (a miter at an angle); otherwise it's read from the additions.
   */
  reach?: { host?: number; guest?: number };
  hardware?: HardwareNeed[];
}

export const emptyBuild = (): FrameBuild => ({
  host: { add: [], cut: [] },
  guest: { add: [], cut: [] },
  derived: [],
});

export type JointBuilder = (ctx: JointCtx, p: ParamValues) => FrameBuild;

export const JOINT_BUILDERS: Partial<Record<JointTypeId, JointBuilder>> = {
  butt: () => emptyBuild(),
};

export function buildJoint(type: JointTypeId, ctx: JointCtx, p: ParamValues): FrameBuild {
  return (JOINT_BUILDERS[type] ?? emptyBuild)(ctx, p);
}
