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

import { current, isDraft } from "immer";
import { Vector3 } from "three";
import { bodySize, faceWorld, oneAcross, worldMatrix } from "../model/transforms.ts";
import type { Axis, FaceName, InstId, Model } from "../model/types.ts";
import { defineCommand } from "./command.ts";
import { moveBy, setSize } from "./partCommands.ts";

export interface StretchPlan {
  moves: InstId[];
  stretches: { inst: InstId; face: FaceName }[];
  blocked?: string;
  /**
   * A moving part is a mirrored linked copy of a part on the fixed side, mirrored across a plane
   * square to the stretch (a case side and its twin): the stretch is shared, half each way. P and
   * the bridges grow about their centers, `moves` go half the change along n (their twins follow
   * through the link), and `fixedMoves` half the other way.
   */
  symmetric?: boolean;
  fixedMoves?: InstId[];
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
    if (def && oneAcross(def.kind) && along.axis !== "L") {
      plan.blocked = `${name} is round (or turned) and joined on both sides; it can't stretch across.`;
      continue;
    }
    plan.stretches.push({ inst: q, face: along.face });
  }
  linkedConflicts(
    model,
    inst,
    plan,
    (q) => side(q) === "fixed" || anchors.includes(q),
    [...df.keys()].filter((q) => side(q) === "fixed"),
  );
  return plan;
}

/** Whether `b`'s placement is `a`'s reflected across a plane whose normal is `n`. */
function mirroredAcross(model: Model, a: InstId, b: InstId, n: Vector3): boolean {
  const rel = worldMatrix(model, b).multiply(worldMatrix(model, a).invert());
  if (rel.determinant() > -0.5) return false;
  const lin = (v: Vector3) => v.clone().transformDirection(rel);
  const [p, q] = perpendiculars(n);
  return lin(n).dot(n) < -1 + 1e-6 && lin(p).dot(p) > 1 - 1e-6 && lin(q).dot(q) > 1 - 1e-6;
}

function perpendiculars(n: Vector3): [Vector3, Vector3] {
  const helper = Math.abs(n.x) < 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
  const p = new Vector3().crossVectors(n, helper).normalize();
  return [p, new Vector3().crossVectors(n, p).normalize()];
}

/**
 * Moving a part moves its linked copies too. If a copy is on the fixed side (or is P), the stretch
 * is shared when the two mirror each other across a plane square to it, and blocked otherwise.
 */
function linkedConflicts(
  model: Model,
  inst: InstId,
  plan: StretchPlan,
  isFixed: (q: InstId) => boolean,
  fixedSide: InstId[],
): void {
  const moving = new Set(plan.moves);
  const twins = new Set<InstId>();
  const name = (q: InstId) => model.instances[q]?.name ?? "A part";
  for (const q of plan.moves) {
    const group = model.instances[q]?.link?.groupId;
    if (!group) continue;
    for (const other of Object.values(model.instances)) {
      if (other.id === q || other.link?.groupId !== group || moving.has(other.id)) continue;
      if (other.id !== inst && !isFixed(other.id)) continue;
      if (other.id !== inst && mirroredAcross(model, q, other.id, plan.normal)) {
        plan.symmetric = true;
        twins.add(other.id);
      } else {
        plan.blocked = `${name(q)} is a linked copy of ${name(other.id)}, which stays put: moving one would move the other. Make ${name(q)} unique to stretch this way.`;
      }
    }
  }
  if (!plan.symmetric) return;
  // The rest of the fixed side goes the other way with the twins, unless a link already takes it.
  const linkedToMoving = new Set(
    plan.moves.map((q) => model.instances[q]?.link?.groupId).filter((g) => g !== undefined),
  );
  plan.fixedMoves = fixedSide.filter((q) => {
    if (twins.has(q) || q === inst) return false;
    if (plan.stretches.some((s) => s.inst === q)) return false;
    const g = model.instances[q]?.link?.groupId;
    return !(g && linkedToMoving.has(g));
  });
}

/**
 * Stretch a face to a new size, carrying the parts joined at it [PARAM-03]: one undo step.
 * Without joints at the face, the same as resizing with the opposite face fixed.
 */
export const stretchFace = defineCommand<{
  inst: InstId;
  face: FaceName;
  value: number;
  /** Bind the size to this expression of model parameters; without one, any binding ends [PARAM-05]. */
  expr?: string;
}>({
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
    // A snapshot that shares every part not yet changed (no copy of the whole model) [NFR-02].
    const before = isDraft(draft) ? (current(draft) as unknown as Model) : model;
    const plan = planStretch(before, args.inst, args.face);
    if (plan.blocked && Math.abs(delta) > 1e-12) return { error: plan.blocked };
    const plus = args.face[1] === "+";
    const centered = plan.symmetric === true;
    const err = setSize.apply(
      draft,
      { inst: args.inst, axis, value: args.value, fixed: centered ? "center" : plus ? "-" : "+" },
      ctx,
    );
    if (err) return err;
    const exprs = { ...def.exprs };
    if (args.expr) exprs[axis] = args.expr;
    else delete exprs[axis];
    if (Object.keys(exprs).length) def.exprs = exprs;
    else delete def.exprs;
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
        {
          inst: s.inst,
          axis: qa,
          value,
          fixed: centered ? "center" : s.face[1] === "+" ? "-" : "+",
        },
        ctx,
      );
      if (e) return e;
    }
    const share = centered ? delta / 2 : delta;
    if (plan.moves.length) {
      const d = plan.normal.clone().multiplyScalar(share);
      const e = moveBy.apply(draft, { insts: plan.moves, delta: [d.x, d.y, d.z] }, ctx);
      if (e) return e;
    }
    if (centered && plan.fixedMoves?.length) {
      const d = plan.normal.clone().multiplyScalar(-share);
      const e = moveBy.apply(draft, { insts: plan.fixedMoves, delta: [d.x, d.y, d.z] }, ctx);
      if (e) return e;
    }
    return undefined;
  },
});
