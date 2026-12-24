/**
 * Align and distribute [SEL-19]: make faces flush or centers line up along a world axis, with
 * the last part picked staying put; or space three or more parts evenly between the outer two.
 * Each moves by `moveBy`, so a linked copy carries its link group, as a drag would.
 */

import type { Box3 } from "three";
import { worldBox } from "../model/transforms.ts";
import type { InstId, Model, Vec3 } from "../model/types.ts";
import { defineCommand } from "./command.ts";
import { moveBy } from "./partCommands.ts";

export type AlignMode = "min" | "center" | "max";
export type DistributeMode = "gaps" | "centers";
export type WorldAxis = 0 | 1 | 2;

const AXIS = ["X", "Y", "Z"] as const;
const coord = (b: Box3, axis: WorldAxis, mode: AlignMode) =>
  mode === "min"
    ? b.min.getComponent(axis)
    : mode === "max"
      ? b.max.getComponent(axis)
      : (b.min.getComponent(axis) + b.max.getComponent(axis)) / 2;
const along = (axis: WorldAxis, d: number): Vec3 => {
  const v: Vec3 = [0, 0, 0];
  v[axis] = d;
  return v;
};

export const alignParts = defineCommand<{
  insts: InstId[];
  axis: WorldAxis;
  mode: AlignMode;
  /** The part the others line up with; the last picked, unless given. */
  to?: InstId;
}>({
  id: "part.align",
  label: (a) =>
    a.mode === "center"
      ? `Center on ${AXIS[a.axis]}`
      : `Align ${a.mode === "min" ? "low" : "high"} ${AXIS[a.axis]} faces`,
  apply(draft, args, ctx) {
    const m = draft as unknown as Model;
    const to = args.to ?? args.insts.at(-1);
    if (!to || !m.instances[to])
      return { error: "Pick the parts to align, the one to align to last." };
    if (args.insts.length < 2) return { error: "Align needs two parts or more." };
    const target = coord(worldBox(m, to), args.axis, args.mode);
    for (const id of args.insts) {
      if (id === to) continue;
      const d = target - coord(worldBox(m, id), args.axis, args.mode);
      if (Math.abs(d) < 1e-12) continue;
      const err = moveBy.apply(draft, { insts: [id], delta: along(args.axis, d) }, ctx);
      if (err) return err;
    }
    return undefined;
  },
});

export const distributeParts = defineCommand<{
  insts: InstId[];
  axis: WorldAxis;
  mode: DistributeMode;
}>({
  id: "part.distribute",
  label: (a) => `Distribute on ${AXIS[a.axis]}`,
  apply(draft, args, ctx) {
    const m = draft as unknown as Model;
    if (args.insts.length < 3) return { error: "Distribute needs three parts or more." };
    const axis = args.axis;
    const parts = args.insts
      .map((id) => ({ id, box: worldBox(m, id) }))
      .sort((a, b) => coord(a.box, axis, "center") - coord(b.box, axis, "center"));
    const first = parts[0];
    const last = parts.at(-1);
    if (!first || !last) return undefined;
    const n = parts.length;
    const size = (b: Box3) => b.max.getComponent(axis) - b.min.getComponent(axis);
    if (args.mode === "centers") {
      const c0 = coord(first.box, axis, "center");
      const step = (coord(last.box, axis, "center") - c0) / (n - 1);
      for (let i = 1; i < n - 1; i++) {
        const p = parts[i];
        if (!p) continue;
        const d = c0 + i * step - coord(p.box, axis, "center");
        const err = moveBy.apply(draft, { insts: [p.id], delta: along(axis, d) }, ctx);
        if (err) return err;
      }
      return undefined;
    }
    const span = last.box.max.getComponent(axis) - first.box.min.getComponent(axis);
    const gap = (span - parts.reduce((s, p) => s + size(p.box), 0)) / (n - 1);
    if (gap < -1e-9) return { error: "The parts are wider than the space between the outer two." };
    let at = first.box.max.getComponent(axis) + gap;
    for (let i = 1; i < n - 1; i++) {
      const p = parts[i];
      if (!p) continue;
      const d = at - p.box.min.getComponent(axis);
      const err = moveBy.apply(draft, { insts: [p.id], delta: along(axis, d) }, ctx);
      if (err) return err;
      at += size(p.box) + gap;
    }
    return undefined;
  },
});
