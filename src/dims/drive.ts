/**
 * Driving dimensions (design §13.1) [DIM-09, PARAM-04]: a typed value becomes a model change. A
 * size stretches the part from its + face (propagating to parts that touch it, PARAM-03); a
 * cylinder's diameter resizes around its axis; a gap moves the far part (and its linked copies).
 * Typed values don't stop at collisions [COLL-03].
 */

import type { Command } from "../commands/command.ts";
import { moveBy, setSize } from "../commands/partCommands.ts";
import { stretchFace } from "../commands/propagate.ts";
import { oneAcross } from "../model/transforms.ts";
import type { Model, Vec3 } from "../model/types.ts";
import type { AutoDim } from "./auto.ts";

// biome-ignore lint/suspicious/noExplicitAny: the command and its args travel together
type AnyCommand = Command<any>;

export type Driven =
  { ok: true; command: AnyCommand; args: unknown } | { ok: false; message: string };

export function drivenCommand(model: Model, dim: AutoDim, value: number): Driven {
  const drive = dim.drive;
  if (!drive)
    return { ok: false, message: "The overall size follows the parts: change a part instead." };
  if (!Number.isFinite(value)) return { ok: false, message: "Type a length." };
  if (drive.kind === "size") {
    if (value <= 0) return { ok: false, message: "A part's size must be more than zero." };
    const inst = model.instances[drive.inst];
    const def = inst && model.definitions[inst.defId];
    if (!def) return { ok: false, message: "That part no longer exists." };
    const axis = drive.face[0] as "L" | "W" | "T";
    if (oneAcross(def.kind) && axis !== "L")
      return {
        ok: true,
        command: setSize,
        args: { inst: drive.inst, axis: "W", value, fixed: "center" },
      };
    return { ok: true, command: stretchFace, args: { inst: drive.inst, face: drive.face, value } };
  }
  if (value < 0) return { ok: false, message: "A gap can't be less than zero." };
  if (!model.instances[drive.move]) return { ok: false, message: "That part no longer exists." };
  const delta: Vec3 = [0, 0, 0];
  delta[drive.axis] = value - dim.value;
  return { ok: true, command: moveBy, args: { insts: [drive.move], delta } };
}
