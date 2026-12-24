/** Helpers for building reference projects with commands, as a user would. */

import { addJoint } from "../../src/commands/jointCommands.ts";
import { mirrorParts } from "../../src/commands/linkCommands.ts";
import { createPart, updateInstances } from "../../src/commands/partCommands.ts";
import type { ModelStore } from "../../src/commands/store.ts";
import { findContact } from "../../src/joints/contact.ts";
import type { JointTypeId, MaterialRef, Model, Quat, Vec3 } from "../../src/model/types.ts";

const S = Math.SQRT1_2;
/** L along X, W up, T toward −Y (a front or back board). */
export const ALONG_X_UP: Quat = [S, 0, 0, S];
/** L along Y, W up, T toward +X (a side board). */
export const ALONG_Y_UP: Quat = [0.5, 0.5, 0.5, 0.5];
/** L up, W along +Y, T toward −X (a leg). */
export const UPRIGHT: Quat = [0, -S, 0, S];
/** Flat: L along X, W along Y, T up. */
export const FLAT: Quat = [0, 0, 0, 1];

export const instId = (m: Model, name: string) =>
  Object.values(m.instances).find((i) => i.name === name)?.id as string;

export function ok(r: { ok: boolean; error?: string }, what: string) {
  if (!r.ok) throw new Error(`${what}: ${r.error}`);
}

export function part(
  store: ModelStore,
  kind: "board" | "panel",
  name: string,
  size: Vec3,
  at: Vec3,
  rotation: Quat,
  material?: MaterialRef,
) {
  ok(
    store.dispatch(createPart, {
      kind,
      name,
      shape: {
        length: size[0],
        width: size[1],
        thickness: size[2],
        ...(kind === "panel" ? { banding: {} } : {}),
      },
      placement: { position: at, rotation, mirrored: false },
      ...(material ? { material } : {}),
    } as never),
    name,
  );
}

/** A joint where two parts meet, found the way the Joint tool finds it. */
export function join(store: ModelStore, type: JointTypeId, host: string, guest: string) {
  const m = store.current();
  const h = instId(m, host);
  const g = instId(m, guest);
  const c = findContact(m, h, g);
  if (!c.ok) throw new Error(`${type} ${host}–${guest}: ${c.reason}`);
  ok(
    store.dispatch(addJoint, {
      type,
      host: { inst: h, face: c.contact.hostFace },
      guest: { inst: g, face: c.contact.guestFace },
    }),
    `${type} ${host}–${guest}`,
  );
}

/** Mirror parts across a plane as linked copies, and name the copies. */
export function mirror(store: ModelStore, names: string[], point: Vec3, normal: Vec3, copyNames: string[]) {
  const before = new Set(Object.keys(store.current().instances));
  const { command, args } = mirrorParts(
    names.map((n) => instId(store.current(), n)),
    point,
    normal,
  );
  ok(store.dispatch(command, args), `mirror ${names.join(", ")}`);
  const copies = Object.values(store.current().instances).filter((i) => !before.has(i.id));
  // Copies come in the order of the originals.
  copies.forEach((c, i) => {
    const name = copyNames[names.indexOf(c.name)] ?? copyNames[i];
    if (name) ok(store.dispatch(updateInstances, { insts: [c.id], changes: { name } }), "rename");
  });
}
