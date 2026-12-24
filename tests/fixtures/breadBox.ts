/**
 * The Phase 3 drop-front bread box, built with commands: 1/2″ cherry, 16 wide, 10 deep and 9 1/2
 * tall. The sides and back sit in rabbets in the bottom and top, the back in rabbets in the
 * sides; the front drops down on two butt hinges along its bottom edge, with a knob at the top.
 */

import { createModelStore, type ModelStore } from "../../src/commands/store.ts";
import { createEmptyModel } from "../../src/model/factory.ts";
import type { Vec3 } from "../../src/model/types.ts";
import { ALONG_X_UP, FLAT, hardware, join, mirror, part, UPRIGHT } from "./build.ts";

const X: Vec3 = [1, 0, 0];
const Z: Vec3 = [0, 0, 1];

export function buildBreadBox(): ModelStore {
  const store = createModelStore(createEmptyModel({ units: "in", title: "Drop-front bread box" }));
  const [W, D, H, t] = [16, 10, 9.5, 0.5];
  const inside = H - 2 * t;
  part(store, "board", "Bottom", [W, D, t], [0, 0, 0], FLAT);
  part(store, "board", "Top", [W, D, t], [0, 0, H - t], FLAT);
  part(store, "board", "Left side", [inside, D, t], [t, 0, t], UPRIGHT);
  mirror(store, ["Left side"], [W / 2, 0, 0], [1, 0, 0], ["Right side"]);
  part(store, "board", "Back", [W - 2 * t, inside, t], [t, D, t], ALONG_X_UP);
  for (const host of ["Bottom", "Top"])
    for (const guest of ["Left side", "Right side", "Back"]) join(store, "rabbet", host, guest);
  for (const host of ["Left side", "Right side"]) join(store, "rabbet", host, "Back");
  // The drop front, 1/16″ clear all round, flush with the front edges.
  const gap = 0.0625;
  part(store, "board", "Drop front", [W - 2 * t - 2 * gap, inside - 2 * gap, t], [t + gap, t, t + gap], ALONG_X_UP);
  // Hinges across the joint below it, on the front face; the knob near its top.
  for (const [name, x] of [
    ["Hinge L", 2.5],
    ["Hinge R", W - 2.5 - 1.5],
  ] as const)
    hardware(store, "butt-hinge", "1.5", name, [x, -0.19, t - 0.625], X, Z);
  hardware(store, "knob", "1", "Knob", [W / 2 - 0.5, -1, H - t - 1.75], X, Z);
  return store;
}
