/**
 * Splined miter [JOIN-T08]: an outside corner mitered (as for the secret mitered dovetail), and
 * either a full-length spline in a slot square to the miter, or keys in kerfs sawn across the
 * corner. Splines and keys are loose items in the guest's wood [JOIN-13].
 */

import type { Units } from "../model/types.ts";
import { emptyBuild, type FramePlane, type FrameSolid, JOINT_BUILDERS } from "./build.ts";
import type { Contact } from "./contact.ts";
import { boxRanges, cornerMiter, rng, vec } from "./dovetail.ts";
import { guestSection, type ParamValues, roundDown } from "./params.ts";

const SKIN = 0.01;
const num = (v: unknown, fallback = 0) => (typeof v === "number" ? v : fallback);

export function splinedMiterDefaults(c: Contact, units: Units): ParamValues {
  const s = guestSection(c);
  const inch = units === "in";
  const T = Math.min(s.t, c.host.depth);
  return {
    thickness: inch ? 0.125 : 3, // a saw kerf
    depth: roundDown(T * 0.5, units),
    keys: false,
    keyCount: Math.max(2, Math.round(s.w / (inch ? 3 : 75))),
    keyDepth: roundDown(T * 0.75, units),
  };
}

JOINT_BUILDERS.splinedMiter = ({ contact: c, fitClearance: k, units }, p) => {
  const s = guestSection(c);
  const D = c.host.depth;
  const out = emptyBuild();
  const tol = units === "in" ? 0.001 : 0.025;
  const { side } = cornerMiter(c, k, out, tol);
  const [x0, x1] = rng(c, "guest", s.thin);
  const wide = rng(c, "guest", s.wide);
  const W = wide[1] - wide[0];
  const t = Math.max(0, num(p.thickness));
  // Inside and outside corners in (thin, n).
  const inner: [number, number] = side === "hi" ? [x0, 0] : [x1, 0];
  const outer: [number, number] = side === "hi" ? [x1, D] : [x0, D];
  const big = Math.max(D, x1 - x0) * 2;
  const around = (wr: [number, number]): Extract<FrameSolid, { kind: "box" }> => ({
    kind: "box",
    ...boxRanges(s, [x0 - big, x1 + big], wr, [-big, D + big]),
  });
  /** The half-space a·x ≤ b in (thin, n), as a frame plane (kept side a·x ≥ −b after negating). */
  const atMost = (a: [number, number], b: number): FramePlane => {
    const len = Math.hypot(a[0], a[1]);
    return { normal: vec(s.thin, -a[0] / len, -a[1] / len), offset: -b / len };
  };
  const slab = (a: [number, number], at: number, half: number): FramePlane[] => [
    atMost(a, at + half),
    atMost([-a[0], -a[1]], -(at - half)),
  ];
  const dot = (a: [number, number], b: [number, number]) => a[0] * b[0] + a[1] * b[1];
  const cutBoth = (solid: FrameSolid) => {
    out.host.cut.push(solid);
    out.guest.cut.push(solid);
  };

  if (p.keys === true) {
    // Kerfs across the corner, square to the joint line: the corner within `d` of the outside
    // corner along both faces.
    const d = Math.max(0, num(p.keyDepth));
    const n = Math.max(1, Math.round(num(p.keyCount, 2)));
    const toIn: [number, number] = [inner[0] - outer[0], inner[1] - outer[1]];
    const sx = Math.sign(toIn[0]);
    const diag: [number, number] = [sx, 1 * Math.sign(toIn[1])];
    for (let i = 0; i < n; i++) {
      const at = wide[0] + ((i + 0.5) * W) / n;
      cutBoth({
        ...around([at - (t + k) / 2, at + (t + k) / 2]),
        planes: [atMost(diag, dot(diag, outer) + d)],
      });
      out.derived.push({ kind: "key", length: 2 * d, width: d, thickness: t });
    }
  } else {
    // A slot square to the miter, centered 40% of the way out from the inside corner, `depth`
    // into each part, the full length of the joint.
    const depth = Math.max(0, num(p.depth));
    const m: [number, number] = [outer[0] - inner[0], outer[1] - inner[1]];
    const len = Math.hypot(m[0], m[1]);
    const u: [number, number] = [m[0] / len, m[1] / len];
    const perp: [number, number] = [-u[1], u[0]];
    const center: [number, number] = [inner[0] + u[0] * len * 0.4, inner[1] + u[1] * len * 0.4];
    cutBoth({
      ...around([wide[0] - SKIN, wide[1] + SKIN]),
      planes: [
        ...slab(u, dot(u, center), (t + k) / 2),
        ...slab(perp, dot(perp, center), depth + k / 2),
      ],
    });
    out.derived.push({ kind: "spline", length: W, width: 2 * depth, thickness: t });
  }
  return out;
};
