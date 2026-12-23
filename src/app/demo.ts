/**
 * A small built-in model: a side table with four linked legs, two aprons, a top and a shelf. It
 * is used by `?demo=table` for trying the app and by the browser tests.
 */

import { Matrix4 } from "three";
import { createPart } from "../commands/partCommands.ts";
import { createModelStore } from "../commands/store.ts";
import { createEmptyModel } from "../model/factory.ts";
import { seededIds } from "../model/ids.ts";
import { IDENTITY_PLACEMENT, matrixToAffine } from "../model/transforms.ts";
import type { Model, Placement } from "../model/types.ts";

const at = (
  x: number,
  y: number,
  z: number,
  rotation: Placement["rotation"] = [0, 0, 0, 1],
): Placement => ({
  position: [x, y, z],
  rotation,
  mirrored: false,
});

// Rotations that stand a board on end or on edge.
const UPRIGHT: Placement["rotation"] = [0, -Math.SQRT1_2, 0, Math.SQRT1_2]; // L along +Z
const ON_EDGE: Placement["rotation"] = [Math.SQRT1_2, 0, 0, Math.SQRT1_2]; // T along -Y, W along +Z

export function demoTable(): Model {
  const ids = seededIds(7);
  const store = createModelStore(
    createEmptyModel({ title: "Side table", now: new Date("2026-01-01T00:00:00Z") }),
    {
      ctx: { newId: ids, now: () => new Date("2026-01-01T00:00:00Z") },
    },
  );
  const legSize = 1.75;
  const height = 27.25;
  const depth = 16;
  const width = 20;
  // The first leg; the others are linked mirror copies (the group is made below).
  store.dispatch(createPart, {
    kind: "board",
    name: "Leg",
    shape: { length: height, width: legSize, thickness: legSize },
    placement: at(legSize, 0, 0, UPRIGHT),
  });
  store.dispatch(createPart, {
    kind: "board",
    name: "Front apron",
    shape: { length: width - 2 * legSize, width: 4, thickness: 0.75 },
    placement: at(legSize, 0.75, height - 4, ON_EDGE),
  });
  store.dispatch(createPart, {
    kind: "board",
    name: "Back apron",
    shape: { length: width - 2 * legSize, width: 4, thickness: 0.75 },
    placement: at(legSize, depth, height - 4, ON_EDGE),
  });
  store.dispatch(createPart, {
    kind: "board",
    name: "Top",
    shape: { length: width + 2, width: depth + 2, thickness: 0.75 },
    placement: at(-1, -1, height),
  });
  store.dispatch(createPart, {
    kind: "panel",
    name: "Shelf",
    shape: {
      length: width - 2 * legSize,
      width: depth - 2 * legSize,
      thickness: 23 / 32,
      banding: {},
    },
    placement: at(legSize, legSize, 6),
  });
  const model = structuredClone(store.current());
  // Link the four legs by mirroring across the table's center planes [DUP-03].
  const leg = Object.values(model.instances).find((i) => i.name === "Leg");
  if (!leg) return model;
  const groupId = ids();
  model.linkGroups[groupId] = {
    id: groupId,
    defId: leg.defId,
    base: leg.placement,
    kind: "mirror",
  };
  const mx = new Matrix4().makeTranslation(width, 0, 0).multiply(new Matrix4().makeScale(-1, 1, 1));
  const my = new Matrix4().makeTranslation(0, depth, 0).multiply(new Matrix4().makeScale(1, -1, 1));
  const ops = [new Matrix4(), mx, my, mx.clone().multiply(my)];
  ops.forEach((op, k) => {
    const id = k === 0 ? leg.id : ids();
    if (k > 0) model.rootItems.push({ kind: "inst", id });
    model.instances[id] = {
      ...structuredClone(leg),
      id,
      name: `Leg ${k + 1}`,
      placement: structuredClone(IDENTITY_PLACEMENT),
      link: { groupId, op: matrixToAffine(op) },
    };
  });
  return model;
}
