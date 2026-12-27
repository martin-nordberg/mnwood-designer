/**
 * Valibot schema for .mnwd format version 1 [FILE-03, FILE-09]. Kept frozen once released: a
 * change to the model means a new version, a migration step and a fixture (ADR 0002).
 */

import * as v from "valibot";
import { EDGE_OP_TYPES, type EdgeName, JOINT_TYPE_LIST, type MnwdFile } from "./types.ts";

export const MEDIA_TYPE = "application/vnd.emmenwood.mnwd+json";
export const EXTENSION = ".mnwd";

const num = v.pipe(v.number(), v.finite());
const nonNeg = v.pipe(num, v.minValue(0));
const positive = v.pipe(num, v.gtValue(0));
const unit = v.pipe(num, v.minValue(0), v.maxValue(1));
const id = v.pipe(v.string(), v.minLength(1), v.maxLength(64));
const vec2 = v.tuple([num, num]);
const vec3 = v.tuple([num, num, num]);
const quat = v.tuple([num, num, num, num]);
const affine = v.pipe(v.array(num), v.length(16));
const face = v.picklist(["L-", "L+", "W-", "W+", "T-", "T+"]);
const edge = v.custom<EdgeName>(
  (e) => typeof e === "string" && /^(L|W|T)[+-](L|W|T)[+-]$/.test(e) && e[0] !== e[2],
  "An edge names two faces on different axes, e.g. W+T+",
);
const param = v.union([
  v.strictObject({ auto: v.literal(true) }),
  v.strictObject({ value: v.union([num, v.string(), v.boolean()]) }),
]);

const materialRef = v.variant("kind", [
  v.object({ kind: v.literal("species"), id, quartersawn: v.optional(v.boolean()) }),
  v.object({ kind: v.literal("sheet"), id }),
  v.object({ kind: v.literal("nonwood"), id }),
]);

const settings = v.object({
  units: v.picklist(["in", "mm"]),
  display: v.picklist(["fraction", "decimal"]),
  precisionGeneral: v.pipe(num, v.integer(), v.minValue(1)),
  precisionJoinery: v.pipe(num, v.integer(), v.minValue(1)),
  sliderStep: positive,
  arrowStep: positive,
  allowances: v.object({ length: nonNeg, width: nonNeg, thickness: nonNeg }),
  nominalThicknesses: v.array(positive),
  opacity: unit,
  dimTextSize: v.pipe(num, v.minValue(6), v.maxValue(48)),
  sketchMode: v.boolean(),
  defaultMaterial: materialRef,
  fitClearance: nonNeg,
  humidityRange: v.tuple([nonNeg, nonNeg]),
  wasteFactor: nonNeg,
  easeEdges: v.optional(nonNeg),
  compressOnSave: v.boolean(),
});

const boardShape = v.object({ length: positive, width: positive, thickness: positive });
const panelShape = v.object({
  length: positive,
  width: positive,
  thickness: positive,
  // Optional so that files saved by 1.0.0's Create tool, which left it out, still open.
  banding: v.optional(v.record(face, v.object({ thickness: positive, material: materialRef })), {}),
});
const cylinderShape = v.object({ diameter: positive, length: positive });

const stops = v.variant("autoAtJoints", [
  v.object({ autoAtJoints: v.literal(true), clearance: nonNeg }),
  v.object({ autoAtJoints: v.literal(false), start: nonNeg, end: nonNeg }),
]);

const curveSeg = v.variant("kind", [
  v.object({ kind: v.literal("line"), to: vec2 }),
  v.object({ kind: v.literal("arc"), via: vec2, to: vec2 }),
  v.object({ kind: v.literal("fair"), via: v.array(vec2), to: vec2 }),
]);
const curve2d = v.object({ start: vec2, segs: v.array(curveSeg) });

const shapingOp = v.variant("type", [
  v.object({ id, type: v.literal("arc"), face: v.picklist(["W-", "W+"]), curve: curve2d }),
  ...EDGE_OP_TYPES.map((t) =>
    v.object({
      id,
      type: v.literal(t),
      edges: v.array(edge),
      params: v.object({ size: param }),
      stops,
    }),
  ),
  v.object({
    id,
    type: v.literal("raisedPanel"),
    face: v.picklist(["T+", "T-"]),
    style: v.picklist(["bevel", "cove"]),
    params: v.object({ bevel: param, edge: param, shoulder: param }),
  }),
  v.object({
    id,
    type: v.literal("hole"),
    face,
    shape: v.picklist(["round", "rect"]),
    at: vec2,
    size: v.tuple([positive, nonNeg]),
    depth: v.nullable(positive),
    repeat: v.optional(
      v.object({
        count: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(200)),
        spacing: nonNeg,
        along: v.picklist(["u", "v"]),
      }),
    ),
  }),
  v.object({
    id,
    type: v.literal("outline"),
    points: v.pipe(v.array(v.tuple([num, num])), v.minLength(3), v.maxLength(64)),
  }),
  v.object({
    id,
    type: v.literal("taper"),
    faces: v.pipe(v.array(v.picklist(["W-", "W+", "T-", "T+"])), v.minLength(1), v.maxLength(4)),
    startFrom: v.picklist(["L-", "L+"]),
    startOffset: nonNeg,
    endSize: v.object({ w: v.optional(positive), t: v.optional(positive) }),
  }),
]);

const finish = v.variant("kind", [
  v.object({ kind: v.literal("natural") }),
  v.object({ kind: v.literal("paint"), colorId: id }),
  v.object({ kind: v.literal("stain"), tint: v.string(), strength: unit }),
]);

const definitionBase = {
  id,
  material: materialRef,
  grain: v.picklist(["L", "W", "none"]),
  finish,
  shaping: v.array(shapingOp),
  roughStock: v.optional(
    v.object({
      nominal: v.optional(positive),
      allowance: v.optional(v.object({ length: v.optional(nonNeg), width: v.optional(nonNeg) })),
    }),
  ),
  gluedUp: v.optional(v.object({ boards: v.pipe(num, v.integer(), v.minValue(2)) })),
  ease: v.optional(nonNeg),
  exprs: v.optional(
    v.object({ L: v.optional(v.string()), W: v.optional(v.string()), T: v.optional(v.string()) }),
  ),
  notes: v.string(),
};

const definition = v.variant("kind", [
  v.object({ ...definitionBase, kind: v.literal("board"), shape: boardShape }),
  v.object({ ...definitionBase, kind: v.literal("panel"), shape: panelShape }),
  v.object({ ...definitionBase, kind: v.literal("cylinder"), shape: cylinderShape }),
  v.object({
    ...definitionBase,
    kind: v.literal("turned"),
    shape: v.object({
      diameter: positive,
      length: positive,
      profile: curve2d,
      squares: v.array(v.object({ from: nonNeg, to: positive })),
    }),
  }),
  v.object({
    ...definitionBase,
    kind: v.literal("profile"),
    shape: v.object({
      length: positive,
      width: positive,
      thickness: positive,
      outline: curve2d,
    }),
  }),
  v.object({
    ...definitionBase,
    kind: v.literal("bentLam"),
    shape: v.object({
      length: positive,
      width: positive,
      thickness: positive,
      path: curve2d,
      stack: positive,
      plies: v.pipe(num, v.integer(), v.minValue(1), v.maxValue(100)),
    }),
  }),
  v.object({ ...definitionBase, kind: v.literal("solid"), shape: boardShape }),
  v.object({
    ...definitionBase,
    kind: v.literal("hardware"),
    shape: v.object({
      length: positive,
      width: positive,
      thickness: positive,
      item: v.string(),
      size: v.string(),
    }),
  }),
]);

const placement = v.object({ position: vec3, rotation: quat, mirrored: v.boolean() });

const instance = v.object({
  id,
  defId: id,
  name: v.string(),
  label: v.optional(v.string()),
  placement,
  link: v.optional(v.object({ groupId: id, op: affine })),
  opacity: v.optional(unit),
  visible: v.boolean(),
  locked: v.boolean(),
  inCutList: v.boolean(),
  allowOverlapWith: v.optional(v.array(id)),
  exprs: v.optional(
    v.object({ x: v.optional(v.string()), y: v.optional(v.string()), z: v.optional(v.string()) }),
  ),
});

const jointType = v.picklist(JOINT_TYPE_LIST);
const itemRef = v.variant("kind", [
  v.object({ kind: v.literal("inst"), id }),
  v.object({ kind: v.literal("asm"), id }),
]);
const viewKind = v.picklist(["front", "back", "left", "right", "top", "bottom", "iso", "free"]);
const dimOverride = v.object({ offset: v.optional(vec2), deleted: v.optional(v.literal(true)) });

const modelObject = v.object({
  id,
  meta: v.object({
    title: v.string(),
    description: v.string(),
    notes: v.string(),
    created: v.string(),
    modified: v.string(),
  }),
  settings,
  ucsOrigin: vec3,
  definitions: v.record(id, definition),
  instances: v.record(id, instance),
  linkGroups: v.record(
    id,
    v.object({
      id,
      defId: id,
      base: placement,
      kind: v.picklist(["translate", "mirror", "linear", "polar", "mixed"]),
    }),
  ),
  jointFamilies: v.record(
    id,
    v.object({
      id,
      type: jointType,
      params: v.record(v.string(), param),
      presetId: v.optional(v.string()),
    }),
  ),
  joints: v.record(
    id,
    v.object({
      id,
      type: jointType,
      familyId: id,
      host: v.object({ inst: id, face }),
      guest: v.object({ inst: id, face }),
    }),
  ),
  assemblies: v.record(
    id,
    v.object({
      id,
      name: v.string(),
      children: v.array(itemRef),
      explode: v.optional(v.object({ factor: nonNeg })),
    }),
  ),
  rootItems: v.array(itemRef),
  dimensions: v.object({
    overrides: v.record(v.string(), dimOverride),
    manual: v.record(
      id,
      v.object({
        id,
        a: v.object({ inst: id, point: v.string() }),
        b: v.object({ inst: id, point: v.string() }),
        view: v.string(),
        offset: num,
      }),
    ),
  }),
  savedViews: v.record(
    id,
    v.object({
      id,
      name: v.string(),
      camera: v.object({
        kind: viewKind,
        rotation: quat,
        center: vec3,
        unitsPerPx: positive,
        perspective: v.optional(v.boolean()),
        distance: v.optional(positive),
      }),
      visibility: v.record(id, v.boolean()),
      explode: nonNeg,
      xray: v.boolean(),
      // Added after v1.0.0; views saved before have none [VIEW-09].
      section: v.optional(
        v.object({
          normal: vec3,
          point: vec3,
          ref: v.optional(v.object({ instId: id, face, offset: num })),
          on: v.boolean(),
          scope: v.optional(v.array(id)),
          ghost: v.boolean(),
          detached: v.optional(v.boolean()),
        }),
      ),
    }),
  ),
  sheets: v.nullable(
    v.array(
      v.object({
        id,
        name: v.string(),
        paper: v.string(),
        orientation: v.picklist(["portrait", "landscape"]),
        titleBlock: v.record(v.string(), v.string()),
        views: v.array(
          v.object({
            id,
            source: v.string(),
            scale: positive,
            position: vec2,
            scope: v.string(),
            dimOverrides: v.record(v.string(), dimOverride),
            explode: v.optional(v.pipe(num, v.minValue(0), v.maxValue(1.5))),
            hideHidden: v.optional(v.boolean()),
          }),
        ),
        partsTable: v.optional(v.boolean()),
        annotations: v.optional(
          v.array(
            v.variant("kind", [
              v.object({
                id,
                kind: v.literal("dim"),
                view: v.string(),
                a: vec2,
                b: vec2,
                offset: num,
              }),
              v.object({
                id,
                kind: v.literal("note"),
                at: vec2,
                text: v.pipe(v.string(), v.maxLength(2000)),
                leader: v.optional(vec2),
              }),
            ]),
          ),
        ),
      }),
    ),
  ),
  colors: v.record(
    id,
    v.object({
      id,
      palette: v.string(),
      number: v.string(),
      name: v.string(),
      hex: v.pipe(v.string(), v.hexColor()),
    }),
  ),
  stock: v.object({
    boards: v.array(
      v.object({
        species: v.string(),
        thickness: positive,
        length: positive,
        width: v.optional(positive),
        count: v.pipe(num, v.integer(), v.minValue(0)),
      }),
    ),
    sheets: v.array(
      v.object({
        material: v.string(),
        thickness: positive,
        length: positive,
        width: positive,
        count: v.pipe(num, v.integer(), v.minValue(0)),
      }),
    ),
    kerf: nonNeg,
    sheetCuts: v.optional(v.picklist(["rip", "crosscut"])),
  }),
  parameters: v.optional(
    v.array(
      v.object({
        name: v.pipe(v.string(), v.regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "Bad parameter name")),
        expr: v.string(),
      }),
    ),
  ),
});

type ModelShape = v.InferOutput<typeof modelObject>;

/** Every reference in the model names something that exists; the part tree is a tree. */
export function integrityProblems(m: ModelShape): string[] {
  const problems: string[] = [];
  const has = <T>(rec: Record<string, T>, key: string) => Object.hasOwn(rec, key);
  for (const [key, d] of Object.entries(m.definitions))
    if (d.id !== key) problems.push(`definitions.${key}: id does not match its key`);
  for (const [key, i] of Object.entries(m.instances)) {
    if (i.id !== key) problems.push(`instances.${key}: id does not match its key`);
    if (!has(m.definitions, i.defId)) problems.push(`instances.${key}: names a missing definition`);
    if (i.link && !has(m.linkGroups, i.link.groupId))
      problems.push(`instances.${key}: names a missing link group`);
    for (const other of i.allowOverlapWith ?? [])
      if (!has(m.instances, other))
        problems.push(`instances.${key}: allows overlap with a missing part`);
  }
  for (const [key, g] of Object.entries(m.linkGroups))
    if (!has(m.definitions, g.defId))
      problems.push(`linkGroups.${key}: names a missing definition`);
  for (const [key, j] of Object.entries(m.joints)) {
    if (!has(m.instances, j.host.inst) || !has(m.instances, j.guest.inst))
      problems.push(`joints.${key}: names a missing part`);
    if (!has(m.jointFamilies, j.familyId))
      problems.push(`joints.${key}: names a missing joint family`);
    if (j.host.inst === j.guest.inst) problems.push(`joints.${key}: joins a part to itself`);
  }
  // The tree: every reference resolves, and nothing appears twice.
  const seen = new Set<string>();
  const visit = (refs: ModelShape["rootItems"], path: string, depth: number) => {
    if (depth > 64) {
      problems.push(`${path}: assemblies nest too deeply (a cycle?)`);
      return;
    }
    for (const r of refs) {
      const key = `${r.kind}:${r.id}`;
      if (seen.has(key)) {
        problems.push(`${path}: ${r.kind} ${r.id} appears more than once in the tree`);
        continue;
      }
      seen.add(key);
      if (r.kind === "inst") {
        if (!has(m.instances, r.id)) problems.push(`${path}: names a missing part`);
      } else {
        const asm = m.assemblies[r.id];
        if (!asm) problems.push(`${path}: names a missing assembly`);
        else visit(asm.children, `assemblies.${r.id}.children`, depth + 1);
      }
    }
  };
  visit(m.rootItems, "rootItems", 0);
  for (const id of Object.keys(m.instances))
    if (!seen.has(`inst:${id}`)) problems.push(`instances.${id}: not in the part tree`);
  return problems;
}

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
  model: v.pipe(
    modelObject,
    v.rawCheck(({ dataset, addIssue }) => {
      if (!dataset.typed) return;
      for (const message of integrityProblems(dataset.value).slice(0, 20))
        addIssue({ message: `model.${message}` });
    }),
  ),
  thumbnail: v.optional(v.pipe(v.string(), v.startsWith("data:image/png;base64,"))),
});

/** Compile-time check that the schema's output is assignable to the hand-written types. */
type SchemaFile = v.InferOutput<typeof fileSchemaV1>;
const _assignable = (f: SchemaFile): MnwdFile => f;
void _assignable;

export function validateFile(
  json: unknown,
): { ok: true; file: MnwdFile } | { ok: false; issues: string[] } {
  const r = v.safeParse(fileSchemaV1, json);
  if (r.success) return { ok: true, file: r.output as MnwdFile };
  return {
    ok: false,
    issues: r.issues.slice(0, 20).map((i) => {
      const path = v.getDotPath(i);
      return path ? `${path}: ${i.message}` : i.message;
    }),
  };
}
