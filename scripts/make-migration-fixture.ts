/**
 * Write tests/fixtures/migrations/v1.mnwd [NFR-54]: a format-version-1 file that uses every
 * feature version 1 can store (each part kind, joints, shaping ops, assemblies, linked copies,
 * paint, parameters, glue-ups, stock, saved views, sheets with annotations), built on the
 * cabinet. Once v1.0.0 is released this file is frozen: never regenerate it. When the format
 * changes, bump FORMAT_VERSION, add the migration, and write v2.mnwd beside it; the v1 file
 * must still open through the migrations.
 * Run: bun --conditions=browser scripts/make-migration-fixture.ts
 */

import { writeFileSync } from "node:fs";
import { setFinish } from "../src/commands/finishCommands.ts";
import { setSettings, setStock } from "../src/commands/modelCommands.ts";
import { addParameter } from "../src/commands/parameterCommands.ts";
import {
  addShaping,
  createPart,
  type NewShapingOp,
  updateDefinitions,
} from "../src/commands/partCommands.ts";
import { addSheet } from "../src/commands/sheetCommands.ts";
import type { ModelStore } from "../src/commands/store.ts";
import { saveView } from "../src/commands/viewCommands.ts";
import { defaultBentLam } from "../src/geometry/parts/bentLam.ts";
import { defaultProfile } from "../src/geometry/parts/profile.ts";
import { defaultTurned } from "../src/geometry/parts/turned.ts";
import { wrapFile } from "../src/model/factory.ts";
import { BASIC_PALETTE, paintColor } from "../src/model/paint.ts";
import type { DefId, InstId, ViewId } from "../src/model/types.ts";
import { encodeFile } from "../src/persistence/codec.ts";
import { defaultArc } from "../src/tools/shape.tsx";
import { buildCabinet } from "../tests/fixtures/cabinet.ts";

const ok = (r: { ok: boolean; error?: string }, what: string) => {
  if (!r.ok) throw new Error(`${what}: ${r.error}`);
};
const place = (x: number) => ({
  position: [x, -30, 0] as [number, number, number],
  rotation: [0, 0, 0, 1] as [number, number, number, number],
  mirrored: false,
});

function addParts(store: ModelStore) {
  const make = (kind: string, name: string, shape: object, x: number, extra: object = {}) => {
    const ids = { def: `v1-${name}` as DefId, inst: `v1-${name}-1` as InstId };
    ok(
      store.dispatch(createPart, {
        kind,
        name,
        shape,
        placement: place(x),
        ids,
        ...extra,
      } as never),
      name,
    );
    return ids;
  };
  make("turned", "Turning", defaultTurned("in"), 0);
  make("profile", "Bracket foot", defaultProfile("in"), 4);
  make("bentLam", "Bowed apron", defaultBentLam("in"), 12);
  make("cylinder", "Dowel rod", { length: 12, diameter: 0.5 }, 44);
  make("solid", "Glass", { length: 10, width: 8, thickness: 0.25 }, 46, {
    material: { kind: "nonwood", id: "glass" },
  });
  const rail = make("board", "Shaped rail", { length: 20, width: 4, thickness: 0.75 }, 58);
  // Shaping: an edge profile, a taper, an arc and a row of holes.
  const ops: NewShapingOp[] = [
    {
      type: "roundover",
      edges: ["W+T+"],
      params: { size: { value: 0.25 } },
      stops: { autoAtJoints: false, start: 0, end: 0 },
    } as NewShapingOp,
    {
      type: "taper",
      faces: ["W-"],
      startFrom: "L-",
      startOffset: 4,
      endSize: { w: 3, t: 0.75 },
    } as NewShapingOp,
    defaultArc(store.current(), rail.inst, "W+"),
    {
      type: "hole",
      face: "T+",
      shape: "round",
      at: [3, 2],
      size: [0.25, 0.25],
      depth: 0.5,
      repeat: { count: 3, spacing: 2, along: "u" },
    } as NewShapingOp,
  ];
  for (const op of ops) ok(store.dispatch(addShaping, { def: rail.def, op }), `op ${op.type}`);
  const red = paintColor(BASIC_PALETTE.name, BASIC_PALETTE.colors[5] as never);
  ok(
    store.dispatch(setFinish, {
      defs: [rail.def],
      finish: { kind: "paint", colorId: red.id },
      color: red,
    }),
    "paint",
  );
}

const store = buildCabinet();
addParts(store);
const m = store.current();
const panel = Object.values(m.instances).find((i) => i.name === "Panel");
if (!panel) throw new Error("no panel");
ok(
  store.dispatch(updateDefinitions, { defs: [panel.defId], changes: { gluedUp: { boards: 2 } } }),
  "glue-up",
);
ok(store.dispatch(addParameter, { name: "Reveal", expr: "1/8" }), "parameter");
ok(store.dispatch(setSettings, { humidityRange: [5, 11], easeEdges: 0.0625 }), "settings");
ok(
  store.dispatch(setStock, {
    stock: {
      boards: [{ species: "cherry", thickness: 1, length: 96, width: 8, count: 2 }],
      sheets: [{ material: "baltic-birch", thickness: 0.75, length: 96, width: 48, count: 1 }],
      kerf: 0.125,
      sheetCuts: "crosscut",
    },
  }),
  "stock",
);
const S = Math.SQRT1_2;
const visibility = Object.fromEntries(
  Object.keys(store.current().instances).map((id) => [id, !id.startsWith("v1-")]),
);
ok(
  store.dispatch(saveView, {
    view: {
      id: "v1-view" as ViewId,
      name: "Cabinet only, exploded",
      camera: { kind: "free", rotation: [S, 0, 0, S], center: [10, 0, 15], unitsPerPx: 0.04 },
      visibility,
      explode: 0.4,
      xray: true,
    },
  }),
  "saved view",
);
ok(
  store.dispatch(addSheet, {
    sheet: {
      id: "v1-sheet",
      name: "Exploded",
      paper: "tabloid",
      orientation: "landscape",
      titleBlock: { "Drawn by": "Fixture" },
      views: [
        {
          id: "v1-sheet-view",
          source: "v1-view",
          scale: 1 / 8,
          position: [2, 2],
          scope: "model",
          dimOverrides: {},
        },
      ],
      partsTable: true,
      annotations: [
        { id: "v1-note", kind: "note", at: [12, 9], text: "Frozen v1 fixture", leader: [10, 7] },
      ],
    },
  }),
  "sheet",
);

const bytes = await encodeFile(wrapFile(store.current()), false);
writeFileSync(new URL("../tests/fixtures/migrations/v1.mnwd", import.meta.url), bytes);
console.log(`wrote tests/fixtures/migrations/v1.mnwd (${bytes.length} bytes)`);
