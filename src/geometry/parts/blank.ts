/** Blanks: the solid a part starts from, in its local frame (design §7.3 step 1). */

import { bodySize } from "../../model/transforms.ts";
import type { FaceName, PartDefinition } from "../../model/types.ts";
import type { Arena } from "../kernel/arena.ts";
import type { Kernel, Solid, Vec3 } from "../kernel/interface.ts";
import { TAG_BLANK } from "../tags.ts";
import { bandPolygon, lamPath } from "./bentLam.ts";
import { profilePolygon } from "./profile.ts";
import { turnedPolygon } from "./turned.ts";

/** Segments for a full circle of radius r: chord error ≤ `chordError`, clamped to 8–96 [SHAPE-10]. */
export function segmentsFor(radius: number, chordError: number): number {
  if (radius <= chordError) return 8;
  const n = Math.ceil(Math.PI / Math.acos(1 - chordError / radius));
  return Math.max(8, Math.min(96, n + (n % 2)));
}

/** Column-major matrix mapping (x, y, z) → (z, x, y): rotates a +Z cylinder onto +X. */
const Z_TO_X = [0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1];

export function boxAt(k: Kernel, a: Arena, min: Vec3, max: Vec3): Solid {
  const size: Vec3 = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  return a.own(k.translate(a.own(k.box(size)), min));
}

export function buildBlank(k: Kernel, a: Arena, def: PartDefinition, chordError: number): Solid {
  const [l, w, t] = bodySize(def);
  let blank: Solid;
  if (def.kind === "cylinder") {
    const r = def.shape.diameter / 2;
    const cyl = a.own(k.cylinder(r, l, segmentsFor(r, chordError)));
    blank = a.own(k.translate(a.own(k.transform(cyl, Z_TO_X)), [0, r, r]));
  } else if (def.kind === "turned") {
    // The profile revolved about L, then the square sections at full size [PART-04].
    const r = def.shape.diameter / 2;
    const spun = a.own(k.revolve(turnedPolygon(def.shape, chordError), segmentsFor(r, chordError)));
    blank = a.own(k.translate(a.own(k.transform(spun, Z_TO_X)), [0, r, r]));
    const squares = def.shape.squares
      .map((s) => [Math.max(0, s.from), Math.min(l, s.to)] as const)
      .filter(([from, to]) => to - from > 1e-9)
      .map(([from, to]) => boxAt(k, a, [from, 0, 0], [to, w, t]));
    if (squares.length) blank = a.own(k.union([blank, ...squares]));
  } else if (def.kind === "bentLam") {
    // The band along the path, through T, kept within the plan [PART-06].
    const band = a.own(
      k.extrude([bandPolygon(lamPath(def.shape, chordError), def.shape.stack)], t),
    );
    blank = a.own(k.intersect(band, boxAt(k, a, [0, 0, 0], [l, w, t])));
  } else if (def.kind === "profile") {
    // The outline cut through the thickness [PART-05].
    blank = a.own(k.extrude([profilePolygon(def.shape, chordError)], t));
  } else {
    blank = boxAt(k, a, [0, 0, 0], [l, w, t]);
    if (def.kind === "panel") {
      // Edge banding: thin solids added beyond the banded faces [PART-03].
      const extra: Solid[] = [];
      for (const [face, band] of Object.entries(def.shape.banding ?? {}) as [
        FaceName,
        { thickness: number },
      ][]) {
        const b = band.thickness;
        const min: [number, number, number] = [0, 0, 0];
        const max: [number, number, number] = [l, w, t];
        const i = face[0] === "L" ? 0 : face[0] === "W" ? 1 : 2;
        if (face[1] === "+") {
          min[i] = [l, w, t][i] as number;
          max[i] = ([l, w, t][i] as number) + b;
        } else {
          min[i] = -b;
          max[i] = 0;
        }
        extra.push(boxAt(k, a, min, max));
      }
      if (extra.length) blank = a.own(k.union([blank, ...extra]));
    }
  }
  return a.own(k.tag(blank, TAG_BLANK));
}
