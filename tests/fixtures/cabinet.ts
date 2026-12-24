/**
 * The Phase 3 cabinet with two raised-panel doors, built with commands: a 3/4″ Baltic birch case
 * 30 wide, 14 deep and 30 tall (the bottom dadoed in 3″ up, the top rabbeted, a 1/4″ back in
 * grooves), an adjustable shelf on four shelf pins, and two full-overlay frame-and-panel doors
 * from the generator (cherry, mortise and tenon, raised panels), each on two concealed hinges
 * with a bar pull.
 */

import { frameAndPanel, frameAndPanelDefaults } from "../../src/commands/frameAndPanel.ts";
import { createModelStore, type ModelStore } from "../../src/commands/store.ts";
import { createEmptyModel } from "../../src/model/factory.ts";
import type { MaterialRef, Vec3 } from "../../src/model/types.ts";
import { ALONG_X_UP, FLAT, hardware, join, mirror, ok, part, UPRIGHT } from "./build.ts";

const PLY: MaterialRef = { kind: "sheet", id: "baltic-birch" };
const X: Vec3 = [1, 0, 0];
const Y: Vec3 = [0, 1, 0];
const Z: Vec3 = [0, 0, 1];

export function buildCabinet(): ModelStore {
  const store = createModelStore(
    createEmptyModel({ units: "in", title: "Cabinet with raised-panel doors" }),
  );
  const [W, D, H, t, toe] = [30, 14, 30, 0.75, 3];
  // The case: sides the full height, bottom and top between them.
  part(store, "panel", "Left side", [H, D, t], [t, 0, 0], UPRIGHT, PLY);
  mirror(store, ["Left side"], [W / 2, 0, 0], [1, 0, 0], ["Right side"]);
  part(store, "panel", "Bottom", [W - 2 * t, D, t], [t, 0, toe], FLAT, PLY);
  part(store, "panel", "Top", [W - 2 * t, D, t], [t, 0, H - t], FLAT, PLY);
  for (const side of ["Left side", "Right side"]) {
    join(store, "dado", side, "Bottom");
    join(store, "rabbet", side, "Top");
  }
  // The back: 1/4″ in grooves 1/2″ from the back edges.
  part(store, "panel", "Back", [W - 2 * t, H - toe - 2 * t, 0.25], [t, D - 0.5, toe + t], ALONG_X_UP, PLY);
  for (const host of ["Left side", "Right side", "Top", "Bottom"]) join(store, "groove", host, "Back");
  // The shelf, 1/16″ clear of the sides, on shelf pins.
  part(store, "panel", "Shelf", [W - 2 * t - 0.125, D - 1, t], [t + 0.0625, 0.25, 15], FLAT, PLY);
  for (const [name, y] of [
    ["Shelf pin LF", 1.5],
    ["Shelf pin LB", 11.5],
  ] as const)
    hardware(store, "shelf-pin", "1/4", name, [t - 0.625 * 0.55, y, 15 - 0.375], X, Y);
  mirror(store, ["Shelf pin LF", "Shelf pin LB"], [W / 2, 0, 0], [1, 0, 0], ["Shelf pin RF", "Shelf pin RB"]);
  // The doors: full overlay, 1/8″ apart, from 3″ up to the top.
  const door = (W - 0.125) / 2;
  for (const [name, x] of [
    ["Left door", 0],
    ["Right door", door + 0.125],
  ] as const)
    ok(
      store.dispatch(frameAndPanel, {
        ...frameAndPanelDefaults("in"),
        name,
        width: door,
        height: H - toe,
        origin: [x, -t, toe],
        plane: "XZ",
      }),
      name,
    );
  // Hinges behind each door's outer stile; pulls by the meeting stiles.
  hardware(store, "euro-hinge", "Full overlay", "Hinge LL", [0.1, 0, 6], Z, X);
  hardware(store, "euro-hinge", "Full overlay", "Hinge LU", [0.1, 0, H - 6 - 3.74], Z, X);
  hardware(store, "bar-pull", "96 mm centers", "Pull L", [door - 1.125 - 0.236, -t - 1.26, 20], Z, [-1, 0, 0]);
  mirror(store, ["Hinge LL", "Hinge LU", "Pull L"], [W / 2, 0, 0], [1, 0, 0], ["Hinge RL", "Hinge RU", "Pull R"]);
  return store;
}
