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
  | { kind: "cylinder"; u: number; v: number; radius: number; n0: number; n1: number };

/** Loose items a joint calls for, listed in the cut list [JOIN-13]. */
export type DerivedItem =
  | { kind: "dowel"; diameter: number; length: number }
  | {
      kind: "wedge" | "looseTenon" | "spline" | "key";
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
};

export interface FrameBuild {
  host: { add: FrameSolid[]; cut: FrameSolid[] };
  guest: { add: FrameSolid[]; cut: FrameSolid[] };
  derived: DerivedItem[];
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
