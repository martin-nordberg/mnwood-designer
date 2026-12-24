/**
 * Drawer slide clearance [HW-04]: a side-mount slide fills the gap between the drawer's side and
 * the case's; that gap should be the slide's clearance. Listed in the problems drawer.
 */

import { createMemo } from "solid-js";
import { hardwareItem } from "../hardware/catalog.ts";
import { worldAxisOf, worldBox } from "../model/transforms.ts";
import type { InstId, Model } from "../model/types.ts";
import type { Problem } from "./problems.ts";
import type { Session } from "./session.ts";

export interface SlideGap {
  inst: InstId;
  /** The gap between the parts either side, across the slide; undefined when one is missing. */
  gap: number | undefined;
  required: number;
}

/** Each side-mount slide's gap and the clearance it needs, in model units. */
export function slideGaps(model: Model): SlideGap[] {
  const out: SlideGap[] = [];
  const toUnits = model.settings.units === "in" ? 1 / 25.4 : 1;
  for (const inst of Object.values(model.instances)) {
    const def = model.definitions[inst.defId];
    if (def?.kind !== "hardware" || def.shape.item !== "side-slide") continue;
    const item = hardwareItem(def.shape.item);
    const axis = worldAxisOf(model, inst.id, "W");
    if (!item?.sideClearance || !axis) continue;
    const k = axis.index;
    const box = worldBox(model, inst.id);
    const others = [0, 1, 2].filter((i) => i !== k);
    // The nearest part on each side, overlapping the slide's length and height.
    let lo = -Infinity;
    let hi = Infinity;
    for (const other of Object.values(model.instances)) {
      if (other.id === inst.id || !other.visible) continue;
      if (model.definitions[other.defId]?.kind === "hardware") continue;
      const b = worldBox(model, other.id);
      const overlaps = others.every(
        (i) =>
          Math.min(box.max.getComponent(i), b.max.getComponent(i)) >
          Math.max(box.min.getComponent(i), b.min.getComponent(i)),
      );
      if (!overlaps) continue;
      const mid = (box.min.getComponent(k) + box.max.getComponent(k)) / 2;
      if (b.max.getComponent(k) <= mid) lo = Math.max(lo, b.max.getComponent(k));
      else if (b.min.getComponent(k) >= mid) hi = Math.min(hi, b.min.getComponent(k));
    }
    out.push({
      inst: inst.id,
      gap: Number.isFinite(lo) && Number.isFinite(hi) ? hi - lo : undefined,
      required: item.sideClearance * toUnits,
    });
  }
  return out;
}

export function registerHardwareProblems(session: Session): () => void {
  const problems = createMemo(() => {
    const m = session.store.model();
    const tol = m.settings.units === "in" ? 1 / 64 : 0.5;
    const fmt = (v: number) =>
      m.settings.units === "in" ? `${Math.round(v * 64) / 64}″` : `${Math.round(v * 10) / 10} mm`;
    return slideGaps(m).flatMap((g): Problem[] => {
      if (g.gap === undefined || Math.abs(g.gap - g.required) <= tol) return [];
      const name = m.instances[g.inst]?.name ?? "Slide";
      return [
        {
          id: `slide:${g.inst}`,
          kind: "other",
          severity: "warning",
          message: `${name}: the drawer's side clearance is ${fmt(g.gap)}; the slide needs ${fmt(g.required)}`,
          items: [{ kind: "inst", id: g.inst }],
        },
      ];
    });
  });
  return session.problems.register("hardware", problems);
}
