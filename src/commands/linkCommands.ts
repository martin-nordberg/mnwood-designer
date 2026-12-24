/**
 * Linked duplicates (design §5.2) [DUP-01..04, DUP-07, DUP-09]: copies share the definition, and
 * each member's placement is op · base. Duplicating applies a world transform W to each source's
 * op (op' = W · op), so translations, rotations and mirror images all stay in one group.
 */

import { current, type Draft, isDraft } from "immer";
import { Matrix4, Vector3 } from "three";
import { coveredAssemblies, detachRef, sameRef } from "../model/assemblies.ts";
import {
  affineToMatrix,
  matrixToAffine,
  matrixToPlacement,
  placementMatrix,
  resolvedMatrix,
} from "../model/transforms.ts";
import type {
  Affine,
  AsmId,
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

/** "Door" → "Door 2"; "Door 2" → "Door 3": a name no assembly has yet. */
export function nextAssemblyName(model: Model, name: string): string {
  const used = new Set(Object.values(model.assemblies).map((a) => a.name));
  const base = name.replace(/\s+\d+$/, "");
  for (let n = 2; ; n++) if (!used.has(`${base} ${n}`)) return `${base} ${n}`;
}

/**
 * Make linked copies of `insts` under a world transform. An assembly all of whose parts are
 * copied comes back as a new assembly of the copies, beside the first: a linked assembly
 * [DUP-11]. (Joints are offered afterwards, where the copies still touch [DUP-08].)
 */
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
    const covered = coveredAssemblies(model, args.insts);
    const copies = new Map<InstId, InstId>();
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
      copies.set(id, copyId);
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
    const cloneAsm = (aid: AsmId): AsmId => {
      const src = model.assemblies[aid];
      const nid = ctx.newId();
      const copyIds = new Set(copies.values());
      const children: ItemRef[] = (src?.children ?? []).flatMap((r): ItemRef[] => {
        if (r.kind === "asm") return [{ kind: "asm", id: cloneAsm(r.id) }];
        if (copyIds.has(r.id)) return [];
        const c = copies.get(r.id);
        if (!c) return [];
        detachRef(model, { kind: "inst", id: c });
        return [{ kind: "inst", id: c }];
      });
      draft.assemblies[nid] = {
        ...(src ? plain(src) : { name: "Assembly" }),
        id: nid,
        name: nextAssemblyName(model, src?.name ?? "Assembly"),
        children,
      };
      return nid;
    };
    for (const aid of covered) {
      const nid = cloneAsm(aid);
      const ref: ItemRef = { kind: "asm", id: aid };
      const list = (Object.values(draft.assemblies).find((a) =>
        a.children.some((r) => sameRef(r, ref)),
      )?.children ?? draft.rootItems) as Draft<ItemRef>[];
      const at = list.findIndex((r) => sameRef(r, ref));
      list.splice(at + 1, 0, { kind: "asm", id: nid });
    }
    return undefined;
  },
});

/** Rotation by `deg` about an axis through `center`. */
export function rotateAboutMatrix(center: Vec3, axis: Vec3, deg: number): Matrix4 {
  const a = new Vector3(...axis).normalize();
  return new Matrix4()
    .makeTranslation(center[0], center[1], center[2])
    .multiply(new Matrix4().makeRotationAxis(a, (deg * Math.PI) / 180))
    .multiply(new Matrix4().makeTranslation(-center[0], -center[1], -center[2]));
}

/**
 * Run `duplicateLinked` once per transform, then put each source's copies (and each assembly's
 * copies) after it in the order made, not the reverse.
 */
function arrayOf(
  draft: Draft<Model>,
  insts: InstId[],
  transforms: Matrix4[],
  ctx: Parameters<typeof duplicateLinked.apply>[2],
): undefined | { error: string } {
  if (!insts.length) return { error: "Select the parts to copy." };
  const made = new Map<string, string[]>();
  for (const w of transforms) {
    const ids = Object.fromEntries(insts.map((id) => [id, ctx.newId()]));
    const asmsBefore = new Set(Object.keys(draft.assemblies));
    const err = duplicateLinked.apply(draft, { insts, transform: matrixToAffine(w), ids }, ctx);
    if (err) return err;
    for (const [src, copy] of Object.entries(ids)) made.set(src, [...(made.get(src) ?? []), copy]);
    for (const a of Object.keys(draft.assemblies))
      if (!asmsBefore.has(a)) made.set(`asm:${a}`, [a]);
  }
  const order = new Map<string, number>();
  let n = 0;
  for (const list of made.values()) for (const id of list) order.set(id, n++);
  const lists = [draft.rootItems, ...Object.values(draft.assemblies).map((a) => a.children)];
  for (const list of lists) {
    // Within each list, the new items keep their slots but take them in the order made.
    const slots = list.flatMap((r, i) => (order.has(r.id) ? [i] : []));
    const items = slots
      .map((i) => list[i] as Draft<ItemRef>)
      .sort((x, y) => (order.get(x.id) ?? 0) - (order.get(y.id) ?? 0));
    slots.forEach((slot, k) => {
      list[slot] = items[k] as Draft<ItemRef>;
    });
  }
  return undefined;
}

/**
 * Linear array [DUP-05]: `count` in all (the originals first), each `step` from the last; or,
 * with `spread`, the last one `step` away and the rest evenly between. One-time: the copies are
 * linked, but no count or spacing is kept.
 */
export const arrayLinear = defineCommand<{
  insts: InstId[];
  count: number;
  step: Vec3;
  spread?: boolean;
}>({
  id: "part.arrayLinear",
  label: (a) => `Linear array of ${a.count}`,
  apply(draft, args, ctx) {
    if (!Number.isInteger(args.count) || args.count < 2)
      return { error: "An array needs 2 or more." };
    if (args.step.every((v) => Math.abs(v) < 1e-12)) return { error: "Give the copies a spacing." };
    const k = args.spread ? 1 / (args.count - 1) : 1;
    const step = args.step.map((v) => v * k) as Vec3;
    const transforms = Array.from({ length: args.count - 1 }, (_, i) =>
      new Matrix4().makeTranslation(step[0] * (i + 1), step[1] * (i + 1), step[2] * (i + 1)),
    );
    return arrayOf(draft, args.insts, transforms, ctx);
  },
});

/**
 * Polar array [DUP-06]: `count` in all around an axis through `center`: evenly over a full turn,
 * or from 0 to `angle` (both ends included) for less. One-time, like the linear array.
 */
export const arrayPolar = defineCommand<{
  insts: InstId[];
  count: number;
  center: Vec3;
  axis: Vec3;
  /** Degrees; 360 (or more) is a full turn. */
  angle?: number;
}>({
  id: "part.arrayPolar",
  label: (a) => `Polar array of ${a.count}`,
  apply(draft, args, ctx) {
    if (!Number.isInteger(args.count) || args.count < 2)
      return { error: "An array needs 2 or more." };
    const total = args.angle ?? 360;
    if (!(Math.abs(total) > 1e-9)) return { error: "Give the copies an angle to spread over." };
    if (args.axis.every((v) => Math.abs(v) < 1e-12)) return { error: "Pick an axis." };
    const full = Math.abs(total) >= 360 - 1e-9;
    const each = full ? 360 / args.count : total / (args.count - 1);
    const transforms = Array.from({ length: args.count - 1 }, (_, i) =>
      rotateAboutMatrix(args.center, args.axis, each * (i + 1)),
    );
    return arrayOf(draft, args.insts, transforms, ctx);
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
