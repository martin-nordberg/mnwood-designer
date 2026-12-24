/**
 * The Phase 3 hexagonal trivet, built with commands: the frame-and-panel generator's polygon
 * frame (six cherry sides, one member polar-arrayed, 60° miters, 8″ across the flats on
 * 1 1/4″ members, 3/4″ thick) round a 1/4″ plywood panel in a groove, and a hexagonal 1/4″
 * ceramic tile glued on the panel, flush with the frame's top.
 */

import { frameAndPanel, frameAndPanelDefaults } from "../../src/commands/frameAndPanel.ts";
import { addShaping, createPart } from "../../src/commands/partCommands.ts";
import { createModelStore, type ModelStore } from "../../src/commands/store.ts";
import { createEmptyModel } from "../../src/model/factory.ts";
import type { Vec2 } from "../../src/model/types.ts";
import { instId, join, ok } from "./build.ts";

export function buildTrivet(): ModelStore {
  const store = createModelStore(createEmptyModel({ units: "in", title: "Hexagonal trivet" }));
  const [across, member, t, tile] = [8, 1.25, 0.75, 0.25];
  ok(
    store.dispatch(frameAndPanel, {
      ...frameAndPanelDefaults("in"),
      name: "Trivet",
      shape: "polygon",
      sides: 6,
      width: across,
      stile: member,
      thickness: t,
      corners: "miter",
      panel: "flat",
      panelThickness: 0.25,
      panelInset: tile,
      groove: { width: 0.25, depth: 0.25 },
      gap: 0.0625,
      origin: [0, 0, 0],
      plane: "XY",
    }),
    "frame",
  );
  // The tile: a hexagon 1/16″ inside the frame's opening, on the panel.
  const ro = across / 2;
  const rt = ro - member - 0.0625;
  const center: Vec2 = [ro / Math.cos(Math.PI / 6), ro];
  const r = rt / Math.cos(Math.PI / 6);
  const corners = Array.from({ length: 6 }, (_, i): Vec2 => {
    const a = -Math.PI / 2 + Math.PI / 6 + (Math.PI / 3) * i;
    return [r * Math.cos(a), rt + r * Math.sin(a)];
  });
  const xs = corners.map((p) => p[0]);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  ok(
    store.dispatch(createPart, {
      kind: "solid",
      name: "Tile",
      shape: { length: x1 - x0, width: 2 * rt, thickness: tile },
      placement: {
        position: [center[0] + x0, center[1] - rt, t - tile],
        rotation: [0, 0, 0, 1],
        mirrored: false,
      },
      ids: { def: "tile", inst: "tile" },
    } as never),
    "tile",
  );
  const points = corners.map(([x, y]): Vec2 => [x - x0, y]);
  ok(store.dispatch(addShaping, { def: "tile" as never, op: { type: "outline", points } }), "outline");
  // Glued down: a butt joint, tile on the panel.
  join(store, "butt", "Panel", "Tile");
  void instId;
  return store;
}
