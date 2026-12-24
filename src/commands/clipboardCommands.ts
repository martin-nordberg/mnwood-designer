/**
 * Copy, paste and delete of parts [SEL-21, FILE-11]. Copied parts travel as JSON (the system
 * clipboard carries them between windows); a paste gets new IDs, converts units, and keeps link
 * groups and joints whose members all came along.
 */

import type { Draft } from "immer";
import { Matrix4 } from "three";
import { scaleParamLengths } from "../joints/params.ts";
import { assembliesUnder, coveredAssemblies, pruneEmptyAssemblies } from "../model/assemblies.ts";
import { affineToMatrix, resolvedPlacement } from "../model/transforms.ts";
import type {
  Affine,
  Assembly,
  InstId,
  ItemRef,
  Joint,
  JointFamily,
  LinkGroup,
  Model,
  PartDefinition,
  PartInstance,
  Placement,
  Units,
  Vec3,
} from "../model/types.ts";
import { defineCommand } from "./command.ts";
import { nextAssemblyName } from "./linkCommands.ts";
import { nextName } from "./partCommands.ts";

export const CLIP_FORMAT = "emmenwood-parts";

export interface ClipParts {
  format: typeof CLIP_FORMAT;
  version: 1;
  units: Units;
  definitions: PartDefinition[];
  instances: PartInstance[];
  linkGroups: LinkGroup[];
  joints: Joint[];
  jointFamilies: JointFamily[];
  /** Assemblies all of whose parts were copied, nested ones included [ORG-01]. */
  assemblies?: Assembly[];
}

/** The parts and everything they need, ready for the clipboard. */
export function copyParts(model: Model, insts: readonly InstId[]): ClipParts | undefined {
  const ids = new Set(insts.filter((id) => model.instances[id]));
  if (!ids.size) return undefined;
  // Link groups come along only when two or more of their members do.
  const members = new Map<string, number>();
  for (const id of ids) {
    const g = model.instances[id]?.link?.groupId;
    if (g) members.set(g, (members.get(g) ?? 0) + 1);
  }
  const groups = new Set([...members].filter(([, n]) => n >= 2).map(([g]) => g));
  const instances: PartInstance[] = [];
  const defs = new Set<string>();
  for (const id of ids) {
    const inst = model.instances[id] as PartInstance;
    defs.add(inst.defId);
    if (inst.link && !groups.has(inst.link.groupId)) {
      const { link: _, ...rest } = inst;
      instances.push(structuredClone({ ...rest, placement: resolvedPlacement(model, inst) }));
    } else instances.push(structuredClone(inst));
  }
  const joints = Object.values(model.joints).filter(
    (j) => ids.has(j.host.inst) && ids.has(j.guest.inst),
  );
  const families = new Set(joints.map((j) => j.familyId));
  const asms = coveredAssemblies(model, ids).flatMap((a) => [a, ...assembliesUnder(model, a)]);
  return {
    format: CLIP_FORMAT,
    version: 1,
    units: model.settings.units,
    definitions: [...defs].map((d) => structuredClone(model.definitions[d] as PartDefinition)),
    instances,
    linkGroups: [...groups].map((g) => structuredClone(model.linkGroups[g] as LinkGroup)),
    joints: structuredClone(joints),
    jointFamilies: [...families].map((f) => structuredClone(model.jointFamilies[f] as JointFamily)),
    ...(asms.length
      ? { assemblies: asms.map((a) => structuredClone(model.assemblies[a] as Assembly)) }
      : {}),
  };
}

/** Clipboard text to parts, or undefined when it isn't ours. */
export function parseClip(text: string): ClipParts | undefined {
  try {
    const d = JSON.parse(text) as Partial<ClipParts>;
    if (d?.format !== CLIP_FORMAT || d.version !== 1) return undefined;
    if (!Array.isArray(d.definitions) || !Array.isArray(d.instances)) return undefined;
    return { linkGroups: [], joints: [], jointFamilies: [], ...d } as ClipParts;
  } catch {
    return undefined;
  }
}

/** The clip's top-level items, as pasting places them: loose parts, then outer assemblies. */
export function clipRoots(c: ClipParts): ItemRef[] {
  const asms = c.assemblies ?? [];
  const nested = new Set(asms.flatMap((a) => a.children.map((r) => `${r.kind}:${r.id}`)));
  return [
    ...c.instances
      .filter((i) => !nested.has(`inst:${i.id}`))
      .map((i) => ({ kind: "inst" as const, id: i.id })),
    ...asms
      .filter((a) => !nested.has(`asm:${a.id}`))
      .map((a) => ({ kind: "asm" as const, id: a.id })),
  ];
}

/** Every ID in a clip, so the caller can map each to a new one. */
export function clipIds(c: ClipParts): string[] {
  return [
    ...c.definitions.map((d) => d.id),
    ...c.instances.map((i) => i.id),
    ...c.linkGroups.map((g) => g.id),
    ...c.joints.map((j) => j.id),
    ...c.jointFamilies.map((f) => f.id),
    ...(c.assemblies ?? []).map((a) => a.id),
  ];
}

/** The world box corner of a clip's parts nearest the origin, for "paste at the cursor". */
export function clipAnchor(c: ClipParts): Vec3 {
  const m = clipModel(c);
  const out: Vec3 = [Infinity, Infinity, Infinity];
  for (const inst of c.instances) {
    const p = resolvedPlacement(m, inst).position;
    for (const k of [0, 1, 2] as const) out[k] = Math.min(out[k], p[k]);
  }
  return out;
}

function clipModel(c: ClipParts): Model {
  return {
    instances: Object.fromEntries(c.instances.map((i) => [i.id, i])),
    linkGroups: Object.fromEntries(c.linkGroups.map((g) => [g.id, g])),
    definitions: Object.fromEntries(c.definitions.map((d) => [d.id, d])),
  } as unknown as Model;
}

const UNITLESS = /angle|count|faces|segments|degrees|side|direction|through|haunch$/i;

/** Multiply every length in a value (numbers, except unitless keys) by f. */
function scaleLengths<T>(value: T, f: number, key = ""): T {
  if (typeof value === "number") return (UNITLESS.test(key) ? value : value * f) as T;
  if (Array.isArray(value)) return value.map((v) => scaleLengths(v, f, key)) as T;
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, scaleLengths(v, f, k)]),
    ) as T;
  return value;
}

function scalePlacement(p: Placement, f: number): Placement {
  return { ...p, position: p.position.map((v) => v * f) as Vec3 };
}

function scaleAffine(a: Affine, f: number): Affine {
  const out = [...a];
  for (const i of [12, 13, 14]) out[i] = (out[i] ?? 0) * f;
  return out;
}

export interface PasteArgs {
  clip: ClipParts;
  /** World offset added to every pasted part. */
  offset: Vec3;
  /** New ID for each ID in the clip (clipIds). */
  ids: Record<string, string>;
}

export const pasteParts = defineCommand<PasteArgs>({
  id: "part.paste",
  label: (a) =>
    a.clip.instances.length === 1 ? "Paste part" : `Paste ${a.clip.instances.length} parts`,
  apply(draft, { clip, offset, ids }) {
    const id = (old: string) => ids[old] ?? old;
    const f = clip.units === draft.settings.units ? 1 : clip.units === "in" ? 25.4 : 1 / 25.4;
    const shift = new Matrix4().makeTranslation(offset[0], offset[1], offset[2]);
    for (const d of clip.definitions) {
      const def = structuredClone(d);
      def.id = id(d.id);
      if (f !== 1) {
        (def as { shape: unknown }).shape = scaleLengths(def.shape, f);
        def.shaping = scaleLengths(def.shaping, f);
      }
      draft.definitions[def.id] = def as Draft<PartDefinition>;
    }
    for (const g of clip.linkGroups) {
      draft.linkGroups[id(g.id)] = {
        ...structuredClone(g),
        id: id(g.id),
        defId: id(g.defId),
        base: scalePlacement(g.base, f),
      };
    }
    const used = new Set(Object.values(draft.instances).map((i) => i.name));
    for (const src of clip.instances) {
      const inst = structuredClone(src);
      inst.id = id(src.id);
      inst.defId = id(src.defId);
      inst.locked = false;
      if (used.has(inst.name))
        inst.name = nextName(draft as Model, inst.name.replace(/\s+\d+$/, ""));
      used.add(inst.name);
      if (inst.link) {
        // Every member moves by the same world offset: op' = T(offset) · op.
        const op = affineToMatrix(scaleAffine(inst.link.op, f));
        inst.link = { groupId: id(inst.link.groupId), op: shift.clone().multiply(op).toArray() };
      } else {
        const p = scalePlacement(inst.placement, f);
        inst.placement = {
          ...p,
          position: [
            p.position[0] + offset[0],
            p.position[1] + offset[1],
            p.position[2] + offset[2],
          ],
        };
      }
      inst.allowOverlapWith = inst.allowOverlapWith
        ?.map(id)
        .filter((o) => draft.instances[o] || clip.instances.some((c) => id(c.id) === o));
      draft.instances[inst.id] = inst as Draft<PartInstance>;
    }
    // Assemblies come back with their structure; everything else goes to the top level.
    const asms = clip.assemblies ?? [];
    const inClip = (r: ItemRef) =>
      r.kind === "inst"
        ? clip.instances.some((i) => i.id === r.id)
        : asms.some((a) => a.id === r.id);
    for (const a of asms)
      draft.assemblies[id(a.id)] = {
        ...structuredClone(a),
        id: id(a.id),
        name: Object.values(draft.assemblies).some((x) => x.name === a.name)
          ? nextAssemblyName(draft as Model, a.name)
          : a.name,
        children: a.children.filter(inClip).map((r) => ({ kind: r.kind, id: id(r.id) }) as ItemRef),
      };
    for (const r of clipRoots(clip)) draft.rootItems.push({ kind: r.kind, id: id(r.id) });
    for (const fam of clip.jointFamilies) {
      draft.jointFamilies[id(fam.id)] = {
        ...structuredClone(fam),
        id: id(fam.id),
        params: scaleParamLengths(fam.type, fam.params, f),
      };
    }
    for (const j of clip.joints) {
      draft.joints[id(j.id)] = {
        ...structuredClone(j),
        id: id(j.id),
        familyId: id(j.familyId),
        host: { ...j.host, inst: id(j.host.inst) },
        guest: { ...j.guest, inst: id(j.guest.inst) },
      };
    }
    return undefined;
  },
});

/** Delete parts with their joints; unused definitions go too; a link group of one dissolves. */
export const deleteParts = defineCommand<{ insts: InstId[] }>({
  id: "part.delete",
  label: (a, m) =>
    a.insts.length === 1
      ? `Delete ${m.instances[a.insts[0] ?? ""]?.name ?? "part"}`
      : `Delete ${a.insts.length} parts`,
  apply(draft, args) {
    const gone = new Set(args.insts.filter((id) => draft.instances[id]));
    if (!gone.size) return { error: "Nothing to delete." };
    for (const id of gone) {
      const inst = draft.instances[id];
      if (inst?.locked) return { error: `${inst.name} is locked.` };
    }
    for (const [jid, j] of Object.entries(draft.joints))
      if (gone.has(j.host.inst) || gone.has(j.guest.inst)) delete draft.joints[jid];
    const usedFamilies = new Set(Object.values(draft.joints).map((j) => j.familyId));
    for (const fid of Object.keys(draft.jointFamilies))
      if (!usedFamilies.has(fid)) delete draft.jointFamilies[fid];
    for (const id of gone) delete draft.instances[id];
    const keep = (items: Draft<ItemRef>[]) =>
      items.filter((r) => r.kind !== "inst" || !gone.has(r.id));
    draft.rootItems = keep(draft.rootItems);
    for (const a of Object.values(draft.assemblies)) a.children = keep(a.children);
    pruneEmptyAssemblies(draft as Model);
    for (const [dimId, d] of Object.entries(draft.dimensions.manual))
      if (gone.has(d.a.inst) || gone.has(d.b.inst)) delete draft.dimensions.manual[dimId];
    // Link groups: none left → gone; one left → it becomes an ordinary part where it stands.
    for (const g of Object.keys(draft.linkGroups)) {
      const left = Object.values(draft.instances).filter((i) => i.link?.groupId === g);
      if (left.length === 1) {
        const only = left[0] as Draft<PartInstance>;
        const p = resolvedPlacement(draft as Model, only as PartInstance);
        delete only.link;
        only.placement = p;
      }
      if (left.length <= 1) delete draft.linkGroups[g];
    }
    const usedDefs = new Set(Object.values(draft.instances).map((i) => i.defId));
    for (const d of Object.keys(draft.definitions))
      if (!usedDefs.has(d)) delete draft.definitions[d];
    for (const id of Object.keys(draft.instances)) {
      const i = draft.instances[id];
      if (i?.allowOverlapWith) i.allowOverlapWith = i.allowOverlapWith.filter((o) => !gone.has(o));
    }
    return undefined;
  },
});
