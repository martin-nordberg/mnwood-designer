/**
 * The Phase 1 exit-criteria bookcase, built only with commands, as a user would in the standard
 * views: 3/4″ Baltic birch sides (the right one a mirrored linked copy of the left), a top, a
 * bottom and two shelves in dadoes, and a 1/4″ hardboard back in rabbets. 30 × 11 1/4 × 36.
 */

import { addJoint } from "../../src/commands/jointCommands.ts";
import { mirrorParts } from "../../src/commands/linkCommands.ts";
import {
  createPart,
  updateDefinitions,
  updateInstances,
} from "../../src/commands/partCommands.ts";
import { createModelStore, type ModelStore } from "../../src/commands/store.ts";
import { createEmptyModel } from "../../src/model/factory.ts";
import type { FaceName, JointTypeId, Model, Quat, Vec3 } from "../../src/model/types.ts";

const S = Math.SQRT1_2;
/** L up, W back, T toward −X. */
const UPRIGHT: Quat = [0, -S, 0, S];
/** L along X, W up, T toward −Y. */
const BACK: Quat = [S, 0, 0, S];

export const instId = (m: Model, name: string) =>
  Object.values(m.instances).find((i) => i.name === name)?.id as string;

function ok(r: { ok: boolean; error?: string }, what: string) {
  if (!r.ok) throw new Error(`${what}: ${r.error}`);
}

function panel(
  store: ModelStore,
  name: string,
  size: Vec3,
  at: Vec3,
  rotation: Quat = [0, 0, 0, 1],
  material?: { kind: "sheet"; id: string },
) {
  ok(
    store.dispatch(createPart, {
      kind: "panel",
      name,
      shape: { length: size[0], width: size[1], thickness: size[2], banding: {} },
      placement: { position: at, rotation, mirrored: false },
      ...(material ? { material } : {}),
    } as never),
    name,
  );
}

function joint(
  store: ModelStore,
  type: JointTypeId,
  host: string,
  hostFace: FaceName,
  guest: string,
  guestFace: FaceName,
) {
  const m = store.current();
  ok(
    store.dispatch(addJoint, {
      type,
      host: { inst: instId(m, host), face: hostFace },
      guest: { inst: instId(m, guest), face: guestFace },
    }),
    `${type} ${host}–${guest}`,
  );
}

export function buildBookcase(): ModelStore {
  const store = createModelStore(createEmptyModel({ units: "in", title: "Plywood bookcase" }));
  // Left side: x 0–3/4, full depth and height.
  panel(store, "Left side", [36, 11.25, 0.75], [0.75, 0, 0], UPRIGHT);
  // The right side mirrors it across the case's center plane (x = 15).
  const { command, args } = mirrorParts([instId(store.current(), "Left side")], [15, 0, 0], [1, 0, 0]);
  ok(store.dispatch(command, args), "mirror");
  const right = Object.values(store.current().instances).find((i) => i.name !== "Left side");
  if (!right) throw new Error("no mirrored side");
  ok(
    store.dispatch(updateInstances, { insts: [right.id], changes: { name: "Right side" } }),
    "rename",
  );
  // Horizontals between the sides (body 28 1/2 long, 11 deep so the back fits behind them).
  for (const [name, z] of [
    ["Bottom", 3],
    ["Shelf 1", 13.5],
    ["Shelf 2", 24],
    ["Top", 34.5],
  ] as const) {
    panel(store, name, [28.5, 11, 0.75], [0.75, 0, z]);
    joint(store, "dado", "Left side", "T-", name, "L-");
    joint(store, "dado", "Right side", "T-", name, "L+");
  }
  // The back: between the sides, behind the horizontals, from the bottom's underside to the top's.
  panel(store, "Back", [28.5, 32.25, 0.25], [0.75, 11.25, 3], BACK, { kind: "sheet", id: "hardboard" });
  ok(
    store.dispatch(updateDefinitions, {
      defs: [store.current().instances[instId(store.current(), "Back")]?.defId as string],
      changes: { grain: "none" },
    }),
    "back grain",
  );
  joint(store, "rabbet", "Left side", "T-", "Back", "L-");
  joint(store, "rabbet", "Right side", "T-", "Back", "L+");
  return store;
}
