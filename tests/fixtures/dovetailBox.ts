/**
 * The Phase 2 dovetailed box, built with commands: 1/2″ cherry sides 12 × 8 × 4 with through
 * dovetails at the corners (pins on the front and back, tails on the ends), a 1/4″ Baltic birch
 * bottom in grooves, and a 1/2″ lid on top.
 */

import { createModelStore, type ModelStore } from "../../src/commands/store.ts";
import { createEmptyModel } from "../../src/model/factory.ts";
import { ALONG_X_UP, ALONG_Y_UP, FLAT, join, mirror, part } from "./build.ts";

export function buildDovetailBox(): ModelStore {
  const store = createModelStore(createEmptyModel({ units: "in", title: "Dovetailed box" }));
  const t = 0.5;
  // Front and back run the full 12; the ends fit between them (8 − 2 × 1/2).
  // The back and the right end are mirrored copies, so they pair up in the cut list.
  part(store, "board", "Front", [12, 4, t], [0, t, 0], ALONG_X_UP);
  mirror(store, ["Front"], [0, 4, 0], [0, 1, 0], ["Back"]);
  part(store, "board", "Left end", [7, 4, t], [0, t, 0], ALONG_Y_UP);
  mirror(store, ["Left end"], [6, 0, 0], [1, 0, 0], ["Right end"]);
  for (const host of ["Front", "Back"])
    for (const guest of ["Left end", "Right end"]) join(store, "throughDovetail", host, guest);
  // The bottom fills the inside, 1/4 up, and sits in a groove all round.
  part(store, "panel", "Bottom", [11, 7, 0.25], [t, t, 0.25], FLAT, {
    kind: "sheet",
    id: "baltic-birch",
  });
  for (const host of ["Front", "Back", "Left end", "Right end"]) join(store, "groove", host, "Bottom");
  part(store, "board", "Lid", [12, 8, t], [0, 0, 4], FLAT);
  return store;
}
