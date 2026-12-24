/**
 * Assemblies [ORG-01]: named, nestable groups of parts, in the parts tree. An instance or an
 * assembly belongs to at most one container: an assembly's children, or the model's root items.
 */

import type { AsmId, InstId, ItemRef, Model } from "./types.ts";

export const refKey = (r: ItemRef) => `${r.kind}:${r.id}`;
export const sameRef = (a: ItemRef, b: ItemRef) => a.kind === b.kind && a.id === b.id;

/** The list holding `item` (root items or an assembly's children) and the assembly, if any. */
export function containerOf(
  model: Model,
  item: ItemRef,
): { asm?: AsmId; items: ItemRef[] } | undefined {
  if (model.rootItems.some((r) => sameRef(r, item))) return { items: model.rootItems };
  for (const a of Object.values(model.assemblies))
    if (a.children.some((r) => sameRef(r, item))) return { asm: a.id, items: a.children };
  return undefined;
}

/** The assembly directly holding an instance or assembly. */
export const parentAsm = (model: Model, item: ItemRef): AsmId | undefined =>
  containerOf(model, item)?.asm;

/** The instances under an item, recursively, in tree order. */
export function instancesUnder(model: Model, item: ItemRef): InstId[] {
  if (item.kind === "inst") return model.instances[item.id] ? [item.id] : [];
  const asm = model.assemblies[item.id];
  return asm ? asm.children.flatMap((c) => instancesUnder(model, c)) : [];
}

/** The assemblies under an assembly (not itself), recursively. */
export function assembliesUnder(model: Model, asm: AsmId): AsmId[] {
  const a = model.assemblies[asm];
  if (!a) return [];
  return a.children.flatMap((c) =>
    c.kind === "asm" ? [c.id, ...assembliesUnder(model, c.id)] : [],
  );
}

/** `asm` and the assemblies holding it, innermost first. */
export function ancestry(model: Model, item: ItemRef): AsmId[] {
  const out: AsmId[] = [];
  let p = parentAsm(model, item);
  while (p && !out.includes(p)) {
    out.push(p);
    p = parentAsm(model, { kind: "asm", id: p });
  }
  return out;
}

/** Every instance in tree order (what the parts tree shows, flattened). */
export function treeOrder(model: Model): InstId[] {
  return model.rootItems.flatMap((r) => instancesUnder(model, r));
}

/**
 * The topmost assemblies all of whose parts are among `insts` (and that have parts): what a copy
 * or a duplicate of those parts should rebuild as assemblies.
 */
export function coveredAssemblies(model: Model, insts: Iterable<InstId>): AsmId[] {
  const set = new Set(insts);
  const covered = (a: AsmId) => {
    const ids = instancesUnder(model, { kind: "asm", id: a });
    return ids.length > 0 && ids.every((i) => set.has(i));
  };
  return Object.keys(model.assemblies).filter(
    (a) => covered(a) && !ancestry(model, { kind: "asm", id: a }).some(covered),
  );
}

/** Take an item out of its container (works on an Immer draft). */
export function detachRef(model: Model, item: ItemRef): void {
  const c = containerOf(model, item);
  if (!c) return;
  const i = c.items.findIndex((r) => sameRef(r, item));
  if (i >= 0) c.items.splice(i, 1);
}

/** Remove assemblies that hold no parts any more, after a delete (works on an Immer draft). */
export function pruneEmptyAssemblies(model: Model): void {
  for (;;) {
    const empty = Object.keys(model.assemblies).find(
      (a) => !instancesUnder(model, { kind: "asm", id: a }).length,
    );
    if (!empty) return;
    detachRef(model, { kind: "asm", id: empty });
    delete model.assemblies[empty];
  }
}
