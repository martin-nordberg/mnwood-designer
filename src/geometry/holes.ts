/**
 * Holes and cutouts that aren't joinery [PART-15]: shelf-pin and cord holes, round or
 * rectangular cutouts, notches (a rectangle that runs off an edge). A hole is bored into one
 * face of the blank, to a depth or through, and may repeat in a row (a line of shelf-pin holes).
 *
 * Face coordinates (u, v) are measured from the face's low corner along the part's axes:
 * L faces: u = W, v = T; W faces: u = L, v = T; T faces: u = L, v = W.
 */

import type { FaceName, ShapingOp, Vec3 } from "../model/types.ts";
import type { SolidSpec } from "./evaluate.ts";
import { SHAPING_SKIN } from "./shaping.ts";

export type HoleOp = Extract<ShapingOp, { type: "hole" }>;
/** A hole's description, with or without its ID. */
type Hole = Omit<HoleOp, "id">;

const AXES: Record<"L" | "W" | "T", { n: 0 | 1 | 2; u: 0 | 1 | 2; v: 0 | 1 | 2 }> = {
  L: { n: 0, u: 1, v: 2 },
  W: { n: 1, u: 0, v: 2 },
  T: { n: 2, u: 0, v: 1 },
};
export const AXIS_NAMES = ["Length", "Width", "Thickness"] as const;

/** The part axes of a face: its normal n and its (u, v). */
export function faceAxes(face: FaceName) {
  return AXES[face[0] as "L" | "W" | "T"];
}

/** A local point on (or near) the face, in its (u, v). */
export function toFaceCoords(face: FaceName, p: readonly number[]): [number, number] {
  const a = faceAxes(face);
  return [p[a.u] ?? 0, p[a.v] ?? 0];
}

/** The hole centers in face coordinates. */
export function holeCenters(op: Hole): [number, number][] {
  const r = op.repeat;
  const n = r ? Math.max(1, Math.round(r.count)) : 1;
  return Array.from({ length: n }, (_, i) => {
    const d = r ? i * r.spacing : 0;
    return r?.along === "v" ? [op.at[0], op.at[1] + d] : [op.at[0] + d, op.at[1]];
  });
}

/** How deep the hole goes: its depth, or right through. */
export function holeDepth(op: Hole, size: readonly number[]): number {
  const through = size[faceAxes(op.face).n] ?? 0;
  return op.depth === null ? through : Math.min(op.depth, through);
}

/** The cutters, in the part's local frame. */
export function holeSpecs(op: Hole, size: readonly number[]): SolidSpec[] {
  const a = faceAxes(op.face);
  const t = size[a.n] ?? 0;
  const d = holeDepth(op, size);
  const through = op.depth === null || d >= t - 1e-9;
  const plus = op.face[1] === "+";
  // From outside the face to the hole's bottom (past the far face when through).
  const n0 = plus ? t + SHAPING_SKIN : -SHAPING_SKIN;
  const n1 = plus ? (through ? -SHAPING_SKIN : t - d) : through ? t + SHAPING_SKIN : d;
  return holeCenters(op).map(([cu, cv]) => {
    const at = (n: number): Vec3 => {
      const p: Vec3 = [0, 0, 0];
      p[a.n] = n;
      p[a.u] = cu;
      p[a.v] = cv;
      return p;
    };
    if (op.shape === "round")
      return { kind: "rod", from: at(n0), to: at(n1), radius: op.size[0] / 2 };
    const min: Vec3 = [0, 0, 0];
    const max: Vec3 = [0, 0, 0];
    min[a.n] = Math.min(n0, n1);
    max[a.n] = Math.max(n0, n1);
    min[a.u] = cu - op.size[0] / 2;
    max[a.u] = cu + op.size[0] / 2;
    min[a.v] = cv - op.size[1] / 2;
    max[a.v] = cv + op.size[1] / 2;
    return { kind: "box", min, max };
  });
}

/** Why the hole can't be made as given, if it can't. */
export function holeProblem(op: Hole, size: readonly number[]): string | undefined {
  if (!(op.size[0] > 0) || (op.shape === "rect" && !(op.size[1] > 0)))
    return "A hole needs a size greater than zero.";
  if (op.depth !== null && !(op.depth > 0)) return "A hole needs a depth greater than zero.";
  if (op.repeat && (!(op.repeat.count >= 1) || op.repeat.count > 200))
    return "A row of holes has 1 to 200 of them.";
  if (op.repeat && op.repeat.count > 1 && !(op.repeat.spacing > 0))
    return "Holes in a row need a spacing greater than zero.";
  const a = faceAxes(op.face);
  const half =
    op.shape === "round" ? [op.size[0] / 2, op.size[0] / 2] : [op.size[0] / 2, op.size[1] / 2];
  // At least part of every hole on the face (a notch may run off an edge).
  for (const [cu, cv] of holeCenters(op)) {
    const su = size[a.u] ?? 0;
    const sv = size[a.v] ?? 0;
    if (
      cu + (half[0] ?? 0) <= 0 ||
      cu - (half[0] ?? 0) >= su ||
      cv + (half[1] ?? 0) <= 0 ||
      cv - (half[1] ?? 0) >= sv
    )
      return "A hole is off the face.";
  }
  return undefined;
}

/** A new hole's sizes: a 1/4″ or 5 mm shelf-pin hole, 3/8″ or 10 mm deep. */
export function defaultHole(units: "in" | "mm") {
  return units === "in" ? { diameter: 0.25, depth: 0.375 } : { diameter: 5, depth: 10 };
}
