/**
 * Linked duplicates (design §5.2) [DUP-01..04, DUP-07, DUP-09]: copies share the definition, and
 * each member's placement is op · base. Duplicating applies a world transform W to each source's
 * op (op' = W · op), so translations, rotations and mirror images all stay in one group.
 */

import { current, type Draft, isDraft } from "immer";
import { Matrix4, Vector3 } from "three";
import {
  affineToMatrix,
  matrixToAffine,
  matrixToPlacement,
  placementMatrix,
  resolvedMatrix,
} from "../model/transforms.ts";
import type {
  Affine,
  InstId,
  ItemRef,
  LinkGroup,
  Model,
  PartDefinition,
  PartInstance,
  Placement,
  Vec3,
} from "../model/types.ts";
import { defineCommand } from "./command.ts";
import { nextName } from "./partCommands.ts";

type Kind = LinkGroup["kind"];

/** A plain deep copy of a draft (or of plain data). */
const plain = <T>(x: T): T => structuredClone(isDraft(x) ? (current(x as Draft<T>) as T) : x);

/** What a world transform does: a plain translation, a mirror image, or something else. */
export function transformKind(w: Matrix4): Kind {
  if (w.determinant() < 0) return "mirror";
  const e = w.elements;
  const identityLinear = [0, 1, 2, 4, 5, 6, 8, 9, 10].every(
    (i, k) => Math.abs((e[i] ?? 0) - ([1, 0, 0, 0, 1, 0, 0, 0, 1][k] ?? 0)) < 1e-9,
  );
  return identityLinear ? "translate" : "mixed";
}

const combine = (a: Kind, b: Kind): Kind => (a === b ? a : "mixed");

/** Reflection across the plane through `point` with normal `normal`. */
export function mirrorMatrix(point: Vec3, normal: Vec3): Matrix4 {
  const n = new Vector3(...normal).normalize();
  const p = new Vector3(...point);
  const d = n.dot(p);
  const { x, y, z } = n;
  // x' = x − 2 (n·x − d) n
  return new Matrix4().set(
    1 - 2 * x * x,
    -2 * x * y,
    -2 * x * z,
    2 * d * x,
    -2 * x * y,
    1 - 2 * y * y,
    -2 * y * z,
    2 * d * y,
    -2 * x * z,
    -2 * y * z,
    1 - 2 * z * z,
    2 * d * z,
    0,
    0,
    0,
    1,
  );
}

/** Translation, then (optionally) a rotation about world Z through `pivot` [DUP-01, DUP-04]. */
export function moveRotateMatrix(delta: Vec3, angleDeg = 0, pivot: Vec3 = [0, 0, 0]): Matrix4 {
  const t = new Matrix4().makeTranslation(delta[0], delta[1], delta[2]);
  if (!angleDeg) return t;
  const r = new Matrix4()
    .makeTranslation(pivot[0], pivot[1], pivot[2])
    .multiply(new Matrix4().makeRotationZ((angleDeg * Math.PI) / 180))
    .multiply(new Matrix4().makeTranslation(-pivot[0], -pivot[1], -pivot[2]));
  return t.multiply(r);
}

function containerOf(model: Model, inst: InstId): ItemRef[] {
  for (const a of Object.values(model.assemblies ?? {}))
    if (a.children.some((c) => c.kind === "inst" && c.id === inst)) return a.children;
  return model.rootItems;
}

export interface DuplicateArgs {
  insts: InstId[];
  /** World transform, column-major. */
  transform: Affine;
  /** IDs for new things, by source instance (tests and replays). */
  ids?: Record<InstId, InstId>;
  label?: string;
}

/** Make linked copies of `insts` under a world transform. */
export const duplicateLinked = defineCommand<DuplicateArgs>({
  id: "part.duplicate",
  label: (a) =>
    a.label ?? (a.insts.length === 1 ? "Duplicate part" : `Duplicate ${a.insts.length} parts`),
  apply(draft, args, ctx) {
    const w = affineToMatrix(args.transform);
    const kind = transformKind(w);
    const model = draft as unknown as Model;
    if (!args.insts.length) return { error: "Select the parts to copy." };
    for (const id of args.insts) {
      const inst = model.instances[id];
      if (!inst) return { error: "The part no longer exists." };
    }
    for (const id of args.insts) {
      const inst = draft.instances[id] as Draft<PartInstance>;
      // Put the source in a group of its own if it has none.
      let group = inst.link && draft.linkGroups[inst.link.groupId];
      if (!group || !inst.link) {
        const gid = ctx.newId();
        draft.linkGroups[gid] = {
          id: gid,
          defId: inst.defId,
          base: plain(inst.placement as Placement),
          kind,
        };
        inst.link = { groupId: gid, op: new Matrix4().toArray() };
        group = draft.linkGroups[gid];
      } else group.kind = combine(group.kind, kind);
      if (!group) continue;
      const op = w.clone().multiply(affineToMatrix(inst.link.op));
      const copyId = args.ids?.[id] ?? ctx.newId();
      const copy: PartInstance = {
        ...(plain(inst) as PartInstance),
        id: copyId,
        name: nextName(model, inst.name.replace(/\s+\d+$/, "")),
        link: { groupId: group.id, op: matrixToAffine(op) },
        locked: false,
        allowOverlapWith: undefined,
      };
      copy.placement = matrixToPlacement(
        op.clone().multiply(placementMatrix(group.base as Placement)),
      );
      delete copy.allowOverlapWith;
      draft.instances[copyId] = copy as Draft<PartInstance>;
      const container = containerOf(model, id) as Draft<ItemRef[]>;
      const at = container.findIndex((c) => c.kind === "inst" && c.id === id);
      container.splice(at + 1, 0, {
        kind: "inst",
        id: copyId,
      });
    }
    return undefined;
  },
});

/** Mirror across a plane: linked mirrored copies [DUP-02, DUP-03]. */
export const mirrorParts = (
  insts: InstId[],
  point: Vec3,
  normal: Vec3,
  ids?: Record<InstId, InstId>,
) => ({
  command: duplicateLinked,
  args: {
    insts,
    transform: matrixToAffine(mirrorMatrix(point, normal)),
    ids,
    label: insts.length === 1 ? "Mirror part" : `Mirror ${insts.length} parts`,
  } satisfies DuplicateArgs,
});

/**
 * Make unique [DUP-09]: the instance gets its own copy of the definition and a plain placement
 * equal to where it is; the rest of the group carries on (a group of one dissolves).
 */
export const makeUnique = defineCommand<{ inst: InstId; ids?: { def: string } }>({
  id: "part.makeUnique",
  label: (a, m) => `Make ${m.instances[a.inst]?.name ?? "part"} unique`,
  apply(draft, args, ctx) {
    const model = draft as unknown as Model;
    const inst = draft.instances[args.inst];
    const def = inst && draft.definitions[inst.defId];
    if (!inst || !def) return { error: "The part no longer exists." };
    const shared = Object.values(model.instances).filter((i) => i.defId === inst.defId);
    if (shared.length < 2 && !inst.link) return { error: `${inst.name} isn't linked to anything.` };
    const placement = matrixToPlacement(resolvedMatrix(model, inst as PartInstance));
    const defId = args.ids?.def ?? ctx.newId();
    draft.definitions[defId] = {
      ...(plain(def) as PartDefinition),
      id: defId,
    } as Draft<PartDefinition>;
    const groupId = inst.link?.groupId;
    inst.defId = defId;
    inst.placement = placement;
    delete inst.link;
    if (groupId) dissolveIfAlone(draft, groupId);
    return undefined;
  },
});

/** A group with one member left is no group: the member gets its plain placement back. */
export function dissolveIfAlone(draft: Draft<Model>, groupId: string): void {
  const model = draft as unknown as Model;
  const left = Object.values(draft.instances).filter((i) => i.link?.groupId === groupId);
  if (left.length > 1) return;
  for (const i of left) {
    i.placement = matrixToPlacement(resolvedMatrix(model, i as PartInstance));
    delete i.link;
  }
  delete draft.linkGroups[groupId];
}
