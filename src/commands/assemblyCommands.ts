/** Assembly commands [ORG-01, PROP-06]: group, ungroup, regroup by dragging, rename, delete. */

import type { Draft } from "immer";
import {
  ancestry,
  containerOf,
  detachRef,
  instancesUnder,
  pruneEmptyAssemblies,
  refKey,
  sameRef,
} from "../model/assemblies.ts";
import type { AsmId, Assembly, ItemRef, Model } from "../model/types.ts";
import { deleteParts } from "./clipboardCommands.ts";
import { type CommandError, defineCommand } from "./command.ts";

const detach = (draft: Draft<Model>, item: ItemRef) => detachRef(draft as Model, item);

function listOf(draft: Draft<Model>, asm: AsmId | null): Draft<ItemRef>[] | undefined {
  if (!asm) return draft.rootItems;
  return draft.assemblies[asm]?.children;
}

function exists(model: Model, r: ItemRef): boolean {
  return r.kind === "inst" ? !!model.instances[r.id] : !!model.assemblies[r.id];
}

/** Unique items, dropping any held (at any depth) by another listed assembly. */
function topmost(model: Model, items: ItemRef[]): ItemRef[] {
  const asms = new Set(items.filter((r) => r.kind === "asm").map((r) => r.id));
  const seen = new Set<string>();
  return items.filter((r) => {
    if (seen.has(refKey(r))) return false;
    seen.add(refKey(r));
    return !ancestry(model, r).some((a) => asms.has(a));
  });
}

/** Group items into a new assembly, placed where the first of them was [ORG-01]. */
export const createAssembly = defineCommand<{ items: ItemRef[]; name: string; id?: AsmId }>({
  id: "asm.create",
  label: (a) => `Group into ${a.name}`,
  apply(draft, args, ctx) {
    const model = draft as unknown as Model;
    const items = topmost(model, args.items);
    if (!items.length) return { error: "Select the parts to group." };
    if (!items.every((r) => exists(model, r))) return { error: "A part no longer exists." };
    const first = items[0] as ItemRef;
    const where = containerOf(model, first);
    const parent = where?.asm ?? null;
    // Where the earliest grouped item in that list stood, once the grouped items are out of it.
    const list0 = where?.items ?? [];
    const grouped = (r: ItemRef) => items.some((x) => sameRef(x, r));
    const firstAt = list0.findIndex(grouped);
    const at = list0.slice(0, Math.max(0, firstAt)).filter((r) => !grouped(r)).length;
    const id = args.id ?? ctx.newId();
    for (const r of items) detach(draft, r);
    draft.assemblies[id] = {
      id,
      name: args.name.trim() || "Assembly",
      children: items.map((r) => ({ ...r })),
    };
    const list = listOf(draft, parent);
    if (!list) return { error: "The assembly no longer exists." };
    list.splice(Math.min(at, list.length), 0, { kind: "asm", id });
    return undefined;
  },
});

/** Ungroup: the assembly's children take its place in its container. */
export const dissolveAssembly = defineCommand<{ asm: AsmId }>({
  id: "asm.dissolve",
  label: (a, m) => `Ungroup ${m.assemblies[a.asm]?.name ?? "assembly"}`,
  apply(draft, args) {
    const asm = draft.assemblies[args.asm];
    if (!asm) return { error: "The assembly no longer exists." };
    const ref: ItemRef = { kind: "asm", id: args.asm };
    const c = containerOf(draft as Model, ref);
    const list = (c?.items ?? draft.rootItems) as Draft<ItemRef>[];
    const i = list.findIndex((r) => sameRef(r, ref));
    list.splice(i < 0 ? list.length : i, i < 0 ? 0 : 1, ...asm.children);
    delete draft.assemblies[args.asm];
    return undefined;
  },
});

/**
 * Move items into an assembly (or the root, `into: null`) before `before`, or at the end: the
 * parts tree's drag and drop. An assembly can't go inside itself.
 */
export const moveItems = defineCommand<{ items: ItemRef[]; into: AsmId | null; before?: ItemRef }>({
  id: "asm.moveItems",
  label: (a, m) => `Move to ${a.into ? (m.assemblies[a.into]?.name ?? "assembly") : "top level"}`,
  apply(draft, args) {
    const model = draft as unknown as Model;
    if (args.into && !model.assemblies[args.into])
      return { error: "The assembly no longer exists." };
    const items = topmost(model, args.items).filter(
      (r) => !(args.before && sameRef(r, args.before)),
    );
    if (!items.length) return undefined;
    if (args.into) {
      const target: ItemRef = { kind: "asm", id: args.into };
      const chain = [args.into, ...ancestry(model, target)];
      if (items.some((r) => r.kind === "asm" && chain.includes(r.id)))
        return { error: "An assembly can't go inside itself." };
    }
    for (const r of items) detach(draft, r);
    const list = listOf(draft, args.into);
    if (!list) return { error: "The assembly no longer exists." };
    const at = args.before ? list.findIndex((r) => sameRef(r, args.before as ItemRef)) : -1;
    list.splice(at < 0 ? list.length : at, 0, ...items.map((r) => ({ ...r })));
    return undefined;
  },
});

export const updateAssembly = defineCommand<{
  asm: AsmId;
  changes: Partial<Pick<Assembly, "name" | "explode">>;
}>({
  id: "asm.update",
  label: (a, m) =>
    a.changes.name !== undefined
      ? `Rename ${m.assemblies[a.asm]?.name ?? "assembly"}`
      : "Change assembly",
  apply(draft, args) {
    const asm = draft.assemblies[args.asm];
    if (!asm) return { error: "The assembly no longer exists." };
    if (args.changes.name !== undefined) {
      const name = args.changes.name.trim();
      if (!name) return { error: "An assembly needs a name." };
      asm.name = name;
    }
    if ("explode" in args.changes) {
      if (args.changes.explode) asm.explode = { ...args.changes.explode };
      else delete asm.explode;
    }
    return undefined;
  },
});

/** Delete an assembly with every part in it. */
export const deleteAssembly = defineCommand<{ asm: AsmId }>({
  id: "asm.delete",
  label: (a, m) => `Delete ${m.assemblies[a.asm]?.name ?? "assembly"}`,
  apply(draft, args, ctx): undefined | CommandError {
    const model = draft as unknown as Model;
    if (!model.assemblies[args.asm]) return { error: "The assembly no longer exists." };
    const insts = instancesUnder(model, { kind: "asm", id: args.asm });
    if (insts.length) {
      const err = deleteParts.apply(draft, { insts }, ctx);
      if (err) return err;
    }
    // deleteParts removes assemblies left empty; this one may have had no parts at all.
    pruneEmptyAssemblies(draft as Model);
    return undefined;
  },
});
