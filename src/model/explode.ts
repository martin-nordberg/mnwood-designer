/**
 * Exploded view (design §10.7, R-6) [VIEW-06]: each part moves away from its assembly's center,
 * level by level: offset = Σ over its levels of k · (center(item) − center(parent)), where k is
 * the explode factor (0–1.5). An assembly's own `explode.factor` scales how far its children
 * spread (0 keeps it together, as a drawer that stays assembled) [PROP-06]. Render-only.
 */

import { Vector3 } from "three";
import { modelBox } from "./transforms.ts";
import type { InstId, ItemRef, Model, Vec3 } from "./types.ts";

export const EXPLODE_MAX = 1.5;

/** The instances under an item, recursively. */
function instancesOf(model: Model, item: ItemRef): InstId[] {
  if (item.kind === "inst") return model.instances[item.id] ? [item.id] : [];
  const asm = model.assemblies[item.id];
  return asm ? asm.children.flatMap((c) => instancesOf(model, c)) : [];
}

/** Each instance's offset at explode factor `k`; parts not listed stay put. */
export function explodeOffsets(model: Model, k: number): Map<InstId, Vec3> {
  const out = new Map<InstId, Vec3>();
  if (!(k > 0)) return out;
  const centers = new Map<string, Vector3>();
  const center = (item: ItemRef) => {
    const key = `${item.kind}:${item.id}`;
    let c = centers.get(key);
    if (!c) {
      const ids = instancesOf(model, item);
      c = ids.length ? modelBox(model, ids).getCenter(new Vector3()) : new Vector3();
      centers.set(key, c);
    }
    return c;
  };
  const visit = (items: ItemRef[], parentCenter: Vector3, acc: Vector3, kk: number) => {
    for (const item of items) {
      const c = center(item);
      const offset = acc.clone().addScaledVector(c.clone().sub(parentCenter), kk);
      if (item.kind === "inst") {
        if (model.instances[item.id]) out.set(item.id, offset.toArray() as Vec3);
      } else {
        const asm = model.assemblies[item.id];
        if (asm) visit(asm.children, c, offset, k * (asm.explode?.factor ?? 1));
      }
    }
  };
  const all = Object.keys(model.instances);
  const root = all.length ? modelBox(model, all).getCenter(new Vector3()) : new Vector3();
  visit(model.rootItems, root, new Vector3(), k);
  return out;
}
