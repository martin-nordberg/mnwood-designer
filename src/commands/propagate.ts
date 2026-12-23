/**
 * Propagation of stretches (design §6.3) [PARAM-01..03]. Stretching part P's face F by d along
 * F's outward normal n carries the parts joined at F with it:
 *
 * 1. Seeds: the parts joined to P at F (parts that merely touch F don't count).
 * 2. Distances from the seeds and from P's other joined neighbours, through joints, never
 *    through P. A part nearer the seeds is on the moving side, nearer the others on the fixed side.
 * 3. A moving-side part joined to a fixed-side part (or as near to both) is a **bridge**: it
 *    stretches, its face on the +n side moving by d. A bridge that has no axis along n (rotated) or
 *    is a cylinder across its diameter **blocks** the stretch, with the reason.
 * 4. Other moving-side parts move by d·n. Fixed-side parts and P's other faces stay put.
 */

import { Vector3 } from "three";
import { bodySize, faceWorld, worldMatrix } from "../model/transforms.ts";
import type { Axis, FaceName, InstId, Model } from "../model/types.ts";
import { defineCommand } from "./command.ts";
import { moveBy, setSize } from "./partCommands.ts";

export interface StretchPlan {
  moves: InstId[];
  stretches: { inst: InstId; face: FaceName }[];
  blocked?: string;
  /** F's outward world normal. */
  normal: Vector3;
}

type Edge = { other: InstId; face: FaceName };

function adjacency(model: Model): Map<InstId, Edge[]> {
  const adj = new Map<InstId, Edge[]>();
  const add = (a: InstId, e: Edge) => adj.set(a, [...(adj.get(a) ?? []), e]);
  for (const j of Object.values(model.joints)) {
    if (!model.instances[j.host.inst] || !model.instances[j.guest.inst]) continue;
    add(j.host.inst, { other: j.guest.inst, face: j.host.face });
    add(j.guest.inst, { other: j.host.inst, face: j.guest.face });
  }
  return adj;
}

function distances(adj: Map<InstId, Edge[]>, from: InstId[], skip: InstId): Map<InstId, number> {
  const d = new Map<InstId, number>();
  const queue = from.filter((x) => x !== skip);
  for (const q of queue) d.set(q, 0);
  for (let i = 0; i < queue.length; i++) {
    const q = queue[i] as InstId;
    for (const e of adj.get(q) ?? []) {
      if (e.other === skip || d.has(e.other)) continue;
      d.set(e.other, (d.get(q) ?? 0) + 1);
      queue.push(e.other);
    }
  }
  return d;
}

/** The face of `inst` whose outward normal is along +n, if it has one. */
function faceAlong(
  model: Model,
  inst: InstId,
  n: Vector3,
): { face: FaceName; axis: Axis } | undefined {
  const m = worldMatrix(model, inst);
  for (const [i, axis] of (["L", "W", "T"] as const).entries()) {
    const col = new Vector3().setFromMatrixColumn(m, i).normalize();
    const dot = col.dot(n);
    if (Math.abs(Math.abs(dot) - 1) < 1e-6)
      return { face: `${axis}${dot > 0 ? "+" : "-"}` as FaceName, axis };
  }
  return undefined;
}

export function planStretch(model: Model, inst: InstId, face: FaceName): StretchPlan {
  const normal = faceWorld(model, inst, face).normal.clone().normalize();
  const adj = adjacency(model);
  const mine = adj.get(inst) ?? [];
  const seeds = [...new Set(mine.filter((e) => e.face === face).map((e) => e.other))];
  const anchors = [...new Set(mine.filter((e) => e.face !== face).map((e) => e.other))].filter(
    (x) => !seeds.includes(x),
  );
  const plan: StretchPlan = { moves: [], stretches: [], normal };
  if (!seeds.length) return plan;
  const dm = distances(adj, seeds, inst);
  const df = distances(adj, anchors, inst);
  const side = (q: InstId): "moving" | "fixed" | "tie" => {
    const a = dm.get(q) ?? Infinity;
    const b = df.get(q) ?? Infinity;
    return a < b ? "moving" : b < a ? "fixed" : "tie";
  };
  for (const q of dm.keys()) {
    const s = side(q);
    if (s === "fixed") continue;
    // P itself drives the stretch; only fixed-side parts hold a part back.
    const joinedToFixed = (adj.get(q) ?? []).some(
      (e) => e.other !== inst && side(e.other) === "fixed",
    );
    if (s === "moving" && !joinedToFixed) {
      plan.moves.push(q);
      continue;
    }
    // A bridge: it stretches along n.
    const name = model.instances[q]?.name ?? "A part";
    const def = model.definitions[model.instances[q]?.defId ?? ""];
    const along = faceAlong(model, q, normal);
    if (!along) {
      plan.blocked = `${name} is joined on both sides but isn't square to the stretch, so it can't stretch with it.`;
      continue;
    }
    if (def?.kind === "cylinder" && along.axis !== "L") {
      plan.blocked = `${name} is a cylinder joined on both sides; it can't stretch across its diameter.`;
      continue;
    }
    plan.stretches.push({ inst: q, face: along.face });
  }
  return plan;
}

/**
 * Stretch a face to a new size, carrying the parts joined at it [PARAM-03]: one undo step.
 * Without joints at the face, the same as resizing with the opposite face fixed.
 */
export const stretchFace = defineCommand<{ inst: InstId; face: FaceName; value: number }>({
  id: "part.stretch",
  label: (a, m) => `Stretch ${m.instances[a.inst]?.name ?? "part"}`,
  apply(draft, args, ctx) {
    const model = draft as unknown as Model;
    const inst = model.instances[args.inst];
    const def = inst && model.definitions[inst.defId];
    if (!inst || !def) return { error: "The part no longer exists." };
    const axis = args.face[0] as Axis;
    const i = { L: 0, W: 1, T: 2 }[axis];
    const delta = args.value - (bodySize(def)[i] ?? 0);
    // Plan from the model as it stands before anything moves.
    const plan = planStretch(JSON.parse(JSON.stringify(model)) as Model, args.inst, args.face);
    if (plan.blocked && Math.abs(delta) > 1e-12) return { error: plan.blocked };
    const plus = args.face[1] === "+";
    const err = setSize.apply(
      draft,
      { inst: args.inst, axis, value: args.value, fixed: plus ? "-" : "+" },
      ctx,
    );
    if (err) return err;
    if (Math.abs(delta) < 1e-12) return undefined;
    for (const s of plan.stretches) {
      const q = model.instances[s.inst];
      const qd = q && model.definitions[q.defId];
      if (!qd) continue;
      const qa = s.face[0] as Axis;
      const value = (bodySize(qd)[{ L: 0, W: 1, T: 2 }[qa]] ?? 0) + delta;
      if (!(value > 0)) return { error: `${q.name} would shrink to nothing.` };
      const e = setSize.apply(
        draft,
        { inst: s.inst, axis: qa, value, fixed: s.face[1] === "+" ? "-" : "+" },
        ctx,
      );
      if (e) return e;
    }
    if (plan.moves.length) {
      const d = plan.normal.clone().multiplyScalar(delta);
      const e = moveBy.apply(draft, { insts: plan.moves, delta: [d.x, d.y, d.z] }, ctx);
      if (e) return e;
    }
    return undefined;
  },
});
