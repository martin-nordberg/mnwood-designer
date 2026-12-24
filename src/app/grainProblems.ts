/**
 * Cross-grain warnings [GRAIN-02, design §14.4], listed in the problems drawer, never blocking:
 *
 * - **Cross-grain glue**: a glued joint where, along some direction in its glued area, one part
 *   moves (that direction is across its grain) and the other can't (its grain runs that way, or
 *   it's sheet goods), over more than 3″ (75 mm): a wide tenon, a top glued to its apron, a
 *   breadboard end glued along its length.
 * - **Panel gap**: a panel in a frame's groove with less room each side than half its seasonal
 *   movement [GRAIN-03].
 */

import { createMemo } from "solid-js";
import { builtJoints } from "../joints/contributions.ts";
import { formatForSettings } from "../model/format.ts";
import { moves, seasonalMovement } from "../model/movement.ts";
import { bodySize } from "../model/transforms.ts";
import type { InstId, JointId, JointTypeId, Model, PartDefinition } from "../model/types.ts";
import type { Problem } from "./problems.ts";
import type { Session } from "./session.ts";

/** Joints held by hardware or wedges, not glue (and the groove, where a panel floats). */
const NOT_GLUED = new Set<JointTypeId>([
  "groove",
  "pocketScrew",
  "knockDown",
  "bedBolt",
  "camLock",
  "tuskTenon",
]);

export type GrainWarning =
  | {
      kind: "crossGlue";
      joint: JointId;
      /** The part that moves, and the one that holds it. */
      mover: InstId;
      holder: InstId;
      /** The glued area's extent across the mover's grain, and the movement over it. */
      extent: number;
      movement: number;
    }
  | {
      kind: "panelGap";
      joint: JointId;
      panel: InstId;
      frame: InstId;
      gap: number;
      /** The panel's movement across the frame member, and its width that way. */
      movement: number;
      width: number;
    };

/** The glue width past which cross-grain glue fails, in model units. */
export const crossGlueLimit = (model: Model) => (model.settings.units === "in" ? 3 : 75);

const AXES = ["u", "v", "n"] as const;
const grainAxis = (def: PartDefinition) => (def.grain === "L" ? 0 : def.grain === "W" ? 1 : -1);

/** Whether a part is held still along a local axis: its grain runs that way, or it's not wood. */
function fixedAlong(def: PartDefinition, local: number): boolean {
  if (def.kind === "hardware") return false;
  if (!moves(def)) return def.material.kind !== "species";
  return grainAxis(def) === local;
}
const movesAlong = (def: PartDefinition, local: number) => moves(def) && grainAxis(def) !== local;

export function grainWarnings(model: Model): GrainWarning[] {
  const out: GrainWarning[] = [];
  const limit = crossGlueLimit(model);
  for (const b of builtJoints(model)) {
    const { joint, contact: c } = b;
    const host = c.host.def;
    const guest = c.guest.def;
    if (joint.type === "groove") {
      // The panel moves toward the groove's bottom (n) when n is across its grain.
      const gap = typeof b.params.gap === "number" ? b.params.gap : 0;
      const n = c.guestAxes.n;
      if (!movesAlong(guest, n)) continue;
      const width = bodySize(guest)[n] ?? 0;
      const movement = seasonalMovement(model.settings, guest.material, width) ?? 0;
      if (gap + 1e-9 < movement / 2)
        out.push({
          kind: "panelGap",
          joint: joint.id,
          panel: joint.guest.inst,
          frame: joint.host.inst,
          gap,
          movement,
          width,
        });
      continue;
    }
    if (NOT_GLUED.has(joint.type)) continue;
    // The glued area: everything the joint adds or cuts, or else the faces in contact.
    const boxes = [
      ...b.build.host.add,
      ...b.build.host.cut,
      ...b.build.guest.add,
      ...b.build.guest.cut,
    ].filter((s) => s.kind === "box");
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    if (boxes.length)
      for (const s of boxes)
        for (let i = 0; i < 3; i++) {
          lo[i] = Math.min(lo[i] as number, s.min[i] as number);
          hi[i] = Math.max(hi[i] as number, s.max[i] as number);
        }
    else {
      lo[0] = Math.max(c.host.u0, c.guest.u0);
      hi[0] = Math.min(c.host.u1, c.guest.u1);
      lo[1] = Math.max(c.host.v0, c.guest.v0);
      hi[1] = Math.min(c.host.v1, c.guest.v1);
      lo[2] = 0;
      hi[2] = 0;
    }
    let worst: Extract<GrainWarning, { kind: "crossGlue" }> | undefined;
    AXES.forEach((d, i) => {
      const extent = (hi[i] as number) - (lo[i] as number);
      if (!(extent > limit)) return;
      const h = c.hostAxes[d];
      const g = c.guestAxes[d];
      const pair: [PartDefinition, InstId, InstId] | undefined =
        movesAlong(host, h) && fixedAlong(guest, g)
          ? [host, joint.host.inst, joint.guest.inst]
          : movesAlong(guest, g) && fixedAlong(host, h)
            ? [guest, joint.guest.inst, joint.host.inst]
            : undefined;
      if (!pair) return;
      const movement = seasonalMovement(model.settings, pair[0].material, extent) ?? 0;
      if (!worst || extent > worst.extent)
        worst = {
          kind: "crossGlue",
          joint: joint.id,
          mover: pair[1],
          holder: pair[2],
          extent,
          movement,
        };
    });
    if (worst) out.push(worst);
  }
  return out;
}

export function grainProblem(model: Model, w: GrainWarning): Problem {
  const fmt = (v: number) => formatForSettings(v, model.settings, { withUnit: true });
  const fine = (v: number) =>
    formatForSettings(v, model.settings, { withUnit: true, joinery: true });
  const name = (id: InstId) => model.instances[id]?.name ?? "A part";
  if (w.kind === "crossGlue")
    return {
      id: `grain:${w.joint}`,
      kind: "movement",
      severity: "warning",
      message: `${name(w.mover)} is glued across its grain to ${name(w.holder)} over ${fmt(w.extent)}; it moves about ${fine(w.movement)} there and the joint may crack. Narrow the glued area or let it float.`,
      items: [{ kind: "joint", id: w.joint }],
    };
  return {
    id: `gap:${w.joint}`,
    kind: "movement",
    severity: "warning",
    message: `${name(w.panel)} moves about ${fine(w.movement)} across its ${fmt(w.width)}; its gap in ${name(w.frame)}'s groove is ${fine(w.gap)}, under the ${fine(w.movement / 2)} it needs each side.`,
    items: [{ kind: "joint", id: w.joint }],
  };
}

export function registerGrainProblems(session: Session): () => void {
  const problems = createMemo(() => {
    const m = session.store.model();
    return grainWarnings(m).map((w) => grainProblem(m, w));
  });
  return session.problems.register("grain", problems);
}
