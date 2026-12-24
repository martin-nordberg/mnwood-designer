/**
 * The Phase 2 Shaker end table, built with commands: a 20 × 18 × 3/4 cherry top at 27″; 1 1/2″
 * legs tapered on their two inside faces to 7/8″ from 5 1/2″ below the top (the other three are
 * mirrored copies of the first); side and back aprons and two front rails joined to the legs
 * with mortise and tenon (the tenons that meet inside a leg are mitered); and a drawer with a
 * half-blind dovetailed front, a through-dovetailed back and a plywood bottom in grooves.
 */

import { addShaping } from "../../src/commands/partCommands.ts";
import { createModelStore, type ModelStore } from "../../src/commands/store.ts";
import { createEmptyModel } from "../../src/model/factory.ts";
import { ALONG_X_UP, ALONG_Y_UP, FLAT, instId, join, mirror, ok, part, UPRIGHT } from "./build.ts";

const PLY = { kind: "sheet", id: "baltic-birch" } as const;

export function buildShakerTable(): ModelStore {
  const store = createModelStore(createEmptyModel({ units: "in", title: "Shaker end table" }));
  const legLength = 26.25;
  const apronTop = legLength;
  const apronWidth = 5;

  // Front-left leg: x 1–2 1/2, y 1–2 1/2. Its inside faces are T− (+X) and W+ (+Y).
  part(store, "board", "Leg FL", [legLength, 1.5, 1.5], [2.5, 1, 0], UPRIGHT);
  const legDef = store.current().instances[instId(store.current(), "Leg FL")]?.defId as string;
  ok(
    store.dispatch(addShaping, {
      def: legDef,
      op: { type: "taper", faces: ["W+", "T-"], startFrom: "L+", startOffset: 5.5, endSize: { w: 0.875, t: 0.875 } },
    }),
    "taper",
  );
  mirror(store, ["Leg FL"], [10, 0, 0], [1, 0, 0], ["Leg FR"]);
  mirror(store, ["Leg FL", "Leg FR"], [0, 9, 0], [0, 1, 0], ["Leg BL", "Leg BR"]);

  // Aprons, 1/4 in from the legs' outer faces; the right one mirrors the left.
  part(store, "board", "Left apron", [13, apronWidth, 0.75], [1.25, 2.5, apronTop - apronWidth], ALONG_Y_UP);
  mirror(store, ["Left apron"], [10, 0, 0], [1, 0, 0], ["Right apron"]);
  part(store, "board", "Back apron", [15, apronWidth, 0.75], [2.5, 16.75, apronTop - apronWidth], ALONG_X_UP);
  // Front rails above and below the drawer opening (z 22 to 25 1/2).
  part(store, "board", "Lower rail", [15, 1.25, 0.75], [2.5, 1.25, apronTop - apronWidth], FLAT);
  part(store, "board", "Upper rail", [15, 1.25, 0.75], [2.5, 1.25, apronTop - 0.75], FLAT);
  for (const [leg, apron] of [
    ["Leg FL", "Left apron"],
    ["Leg BL", "Left apron"],
    ["Leg FR", "Right apron"],
    ["Leg BR", "Right apron"],
    ["Leg BL", "Back apron"],
    ["Leg BR", "Back apron"],
    ["Leg FL", "Lower rail"],
    ["Leg FR", "Lower rail"],
    ["Leg FL", "Upper rail"],
    ["Leg FR", "Upper rail"],
  ] as const)
    join(store, "mortiseTenon", leg, apron);

  // The drawer: 1/16 clear of the opening all round, its front flush with the rails.
  const dz = 22.0625;
  const dh = 3.375;
  part(store, "board", "Drawer front", [14.875, dh, 0.75], [2.5625, 2, dz], ALONG_X_UP);
  part(store, "board", "Drawer left side", [13, dh, 0.5], [2.5625, 2, dz], ALONG_Y_UP);
  mirror(store, ["Drawer left side"], [10, 0, 0], [1, 0, 0], ["Drawer right side"]);
  part(store, "board", "Drawer back", [14.875, dh, 0.5], [2.5625, 15.5, dz], ALONG_X_UP);
  for (const side of ["Drawer left side", "Drawer right side"]) {
    join(store, "halfBlindDovetail", "Drawer front", side);
    join(store, "throughDovetail", "Drawer back", side);
  }
  part(store, "panel", "Drawer bottom", [13.875, 13, 0.25], [3.0625, 2, dz + 0.25], FLAT, PLY);
  for (const host of ["Drawer front", "Drawer back", "Drawer left side", "Drawer right side"])
    join(store, "groove", host, "Drawer bottom");

  part(store, "board", "Top", [20, 18, 0.75], [0, 0, legLength], FLAT);
  return store;
}
