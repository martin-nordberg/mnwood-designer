/**
 * Valibot schema for .mnwd files [FILE-09]. Phase 0 covers the bench subset of the model
 * (src/spike/bench/model.ts); Phase 1 grows it with the full model of docs/design.md §5.
 * Each format version keeps its own schema; migrations run after validation.
 */

import * as v from "valibot";

export const CURRENT_FORMAT_VERSION = 1;
export const MEDIA_TYPE = "application/vnd.emmenwood.mnwd+json";
export const EXTENSION = ".mnwd";

const num = v.pipe(v.number(), v.finite());
const positive = v.pipe(num, v.minValue(0));
const id = v.pipe(v.string(), v.minLength(1), v.maxLength(64));
const vec3 = v.tuple([num, num, num]);
const quat = v.tuple([num, num, num, num]);
const face = v.picklist(["L-", "L+", "W-", "W+", "T-", "T+"]);
const edge = v.picklist(["W-T-", "W-T+", "W+T-", "W+T+"]);
const param = v.union([v.object({ auto: v.literal(true) }), v.object({ value: num })]);

const placement = v.object({ position: vec3, rotation: quat, mirrored: v.boolean() });

const shapingOp = v.variant("type", [
  v.object({
    id,
    type: v.literal("taper"),
    faces: v.array(face),
    startFrom: v.picklist(["L-", "L+"]),
    startOffset: positive,
    endSize: v.object({ w: v.optional(positive), t: v.optional(positive) }),
  }),
  v.object({
    id,
    type: v.literal("roundover"),
    edges: v.array(edge),
    params: v.object({ radius: param }),
  }),
]);

const definition = v.object({
  id,
  kind: v.literal("board"),
  shape: v.object({ length: positive, width: positive, thickness: positive }),
  material: v.object({ species: v.string() }),
  grain: v.literal("L"),
  shaping: v.array(shapingOp),
  notes: v.string(),
});

const instance = v.object({
  id,
  defId: id,
  name: v.string(),
  placement,
  link: v.optional(v.object({ groupId: id, op: v.pipe(v.array(num), v.length(16)) })),
  visible: v.boolean(),
  locked: v.boolean(),
  inCutList: v.boolean(),
});

const itemRef = v.object({ kind: v.picklist(["inst", "asm"]), id });

const model = v.pipe(
  v.object({
    id,
    meta: v.object({
      title: v.string(),
      description: v.string(),
      notes: v.string(),
      created: v.string(),
      modified: v.string(),
    }),
    settings: v.object({
      units: v.picklist(["in", "mm"]),
      display: v.picklist(["fraction", "decimal"]),
      precisionGeneral: v.pipe(num, v.integer(), v.minValue(1)),
      precisionJoinery: v.pipe(num, v.integer(), v.minValue(1)),
    }),
    ucsOrigin: vec3,
    definitions: v.record(id, definition),
    instances: v.record(id, instance),
    linkGroups: v.record(
      id,
      v.object({ id, defId: id, base: placement, kind: v.picklist(["mirror", "translate"]) }),
    ),
    jointFamilies: v.record(
      id,
      v.object({
        id,
        type: v.literal("mortiseTenon"),
        params: v.object({ tenonThickness: param, tenonLength: param, shoulder: param }),
      }),
    ),
    joints: v.record(
      id,
      v.object({
        id,
        type: v.literal("mortiseTenon"),
        familyId: id,
        host: v.object({ inst: id, face }),
        guest: v.object({ inst: id, face }),
      }),
    ),
    assemblies: v.record(id, v.object({ id, name: v.string(), children: v.array(itemRef) })),
    rootItems: v.array(itemRef),
  }),
  // Referential integrity: every reference names something that exists.
  v.check(
    (m) => Object.values(m.instances).every((i) => i.defId in m.definitions),
    "An instance names a missing definition",
  ),
  v.check(
    (m) =>
      Object.values(m.joints).every(
        (j) =>
          j.host.inst in m.instances &&
          j.guest.inst in m.instances &&
          j.familyId in m.jointFamilies,
      ),
    "A joint names a missing part or joint family",
  ),
  v.check(
    (m) =>
      [...m.rootItems, ...Object.values(m.assemblies).flatMap((a) => a.children)].every((r) =>
        r.kind === "inst" ? r.id in m.instances : r.id in m.assemblies,
      ),
    "The part tree names a missing part or assembly",
  ),
);

/** The envelope is checked first, so a newer file is refused before its model is validated. */
export const envelopeSchema = v.object({
  format: v.literal("mnwd"),
  formatVersion: v.pipe(num, v.integer(), v.minValue(1)),
  appVersion: v.string(),
});

export const fileSchemaV1 = v.object({
  format: v.literal("mnwd"),
  formatVersion: v.literal(1),
  appVersion: v.string(),
  model,
  thumbnail: v.optional(v.pipe(v.string(), v.startsWith("data:image/png;base64,"))),
});

export type MnwdFileV1 = v.InferOutput<typeof fileSchemaV1>;
