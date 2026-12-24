/**
 * Per-instance evaluation (design §7.3): everything happens in the instance's local frame.
 *
 *   1. blank  2. joint additions  3. taper  4. shaping cutters  5. joint cuts (batched)
 *   6. tag, mesh, measure
 *
 * `evalInputs` gathers what shapes an instance, and its canonical hash is the evaluation key
 * (§5.7): linked copies with the same joinery get the same key and share one mesh.
 */

import { Matrix4, Quaternion, Vector3 } from "three";
import { hardwareSolids } from "../hardware/catalog.ts";
import { bodySize } from "../model/transforms.ts";
import type {
  EdgeName,
  InstId,
  JointId,
  Model,
  PartDefinition,
  ShapingOp,
  Units,
  Vec2,
  Vec3,
} from "../model/types.ts";
import { hashKey } from "./canonical.ts";
import { featureEdges } from "./edges.ts";
import { holeSpecs } from "./holes.ts";
import { type Arena, withArena } from "./kernel/arena.ts";
import type { Kernel, MeshData, Solid } from "./kernel/interface.ts";
import { buildBlank, segmentsFor } from "./parts/blank.ts";
import {
  arcOutline,
  cutterProfile,
  edgeFrame,
  edgeMatrix,
  edgeOpSize,
  type Footprint,
  outlineCutters,
  raisedPanelCutters,
  SHAPING_SKIN,
  stopIntervals,
  taperPlanes,
} from "./shaping.ts";
import {
  baseTagTable,
  FIRST_DYNAMIC_TAG,
  faceTag,
  TAG_BLANK,
  TAG_SURFACE,
  type TagInfo,
} from "./tags.ts";

/** Chord-error budget for faceting [SHAPE-10]. */
export const CHORD_ERROR: Record<Units, number> = { in: 0.002, mm: 0.05 };

export interface GeometryError {
  /** "blank", "joint 2", "shaping 0"… */
  feature: string;
  message: string;
  jointId?: JointId;
}

/** A solid to add or cut, in the instance's local frame, as a recipe the kernel can build. */
export type SolidSpec =
  | { kind: "box"; min: Vec3; max: Vec3 }
  | { kind: "cylinder"; radius: number; length: number; origin: Vec3; axis: "L" | "W" | "T" }
  | { kind: "union"; parts: SolidSpec[] }
  /** A round bar from `from` to `to` at any angle (a pocket hole). */
  | { kind: "rod"; from: Vec3; to: Vec3; radius: number }
  /** An outline in the XY plane extruded `length` along +Z, then placed by `matrix`. */
  | { kind: "prism"; outline: Vec2[]; matrix: number[]; length: number }
  /** Keep the side of `spec` that `normal` points to, `offset` along it from the origin. */
  | { kind: "trim"; spec: SolidSpec; normal: Vec3; offset: number };

/** What one joint contributes to one of its parts, in that part's local frame. */
export interface JointContribution {
  /** Stable sort key within an instance (canonical, ID-free). */
  type: string;
  role: "host" | "guest";
  params: Record<string, number | string | boolean>;
  add: SolidSpec[];
  cut: SolidSpec[];
  /** Length added beyond L- or L+ (tenons, tongues) [§5.4]. */
  extensions: { face: "L-" | "L+"; length: number }[];
  /** Where the mating part sits on this part's face, for automatic shaping stops [SHAPE-08]. */
  footprint?: Footprint[];
}

/** Supplies the contributions of every joint on an instance; joints/ registers the real one. */
export type ContributionSource = (
  model: Model,
  instId: InstId,
) => { jointId: JointId; contribution: JointContribution }[];

export const noContributions: ContributionSource = () => [];

/** A shaping op without its ID (IDs don't shape anything; linked copies share keys). */
export type ShapingInput = ShapingOp extends infer T
  ? T extends unknown
    ? Omit<T, "id">
    : never
  : never;

export interface EvalInputs {
  part: {
    kind: PartDefinition["kind"];
    shape: PartDefinition["shape"];
    shaping: ShapingInput[];
  };
  contributions: JointContribution[];
  chordError: number;
}

/** Inputs for an instance, plus the joint IDs in the same (canonical) order as contributions. */
const ALL_EDGES: EdgeName[] = [
  "L-W-",
  "L-W+",
  "L+W-",
  "L+W+",
  "L-T-",
  "L-T+",
  "L+T-",
  "L+T+",
  "W-T-",
  "W-T+",
  "W+T-",
  "W+T+",
];

/**
 * Ease edges [SHAPE-11]: a small chamfer on every edge that no other edge op shapes, left
 * alone where joints meet, at most a third of the part's smallest size.
 */
export function withEase(shaping: ShapingInput[], ease: number, size: Vec3): ShapingInput[] {
  if (!(ease > 0)) return shaping;
  const taken = new Set(shaping.flatMap((op) => ("edges" in op ? op.edges : [])));
  const edges = ALL_EDGES.filter((e) => !taken.has(e));
  if (!edges.length) return shaping;
  const r = Math.min(ease, Math.min(...size) / 3);
  return [
    ...shaping,
    {
      type: "chamfer",
      edges,
      params: { size: { value: r } },
      stops: { autoAtJoints: true, clearance: 0 },
    },
  ];
}

export function evalInputs(
  model: Model,
  instId: InstId,
  source: ContributionSource = noContributions,
): { inputs: EvalInputs; jointIds: JointId[] } {
  const inst = model.instances[instId];
  const def = inst && model.definitions[inst.defId];
  if (!inst || !def) throw new Error(`No instance ${instId}`);
  const entries = source(model, instId)
    .map((e) => ({ ...e, sortKey: hashKey(e.contribution) }))
    .sort((a, b) => (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : 0));
  return {
    inputs: {
      part: {
        kind: def.kind,
        shape: def.shape,
        shaping: withEase(
          def.shaping.map(({ id: _id, ...op }) => op as ShapingInput),
          def.kind === "board" || def.kind === "panel"
            ? (def.ease ?? model.settings.easeEdges ?? 0)
            : 0,
          bodySize(def),
        ),
      },
      contributions: entries.map((e) => e.contribution),
      chordError: CHORD_ERROR[model.settings.units],
    },
    jointIds: entries.map((e) => e.jointId),
  };
}

export const evaluationKey = (inputs: EvalInputs) => hashKey(inputs);

export interface EvaluatedPart {
  mesh: MeshData;
  /** Feature-edge segments, xyz pairs, local frame. */
  edges: Float32Array;
  tagTable: TagInfo[];
  bbox: [Vec3, Vec3];
  volume: number;
  /** Overall size including extensions [§5.4]. */
  overall: { L: number; W: number; T: number };
  errors: GeometryError[];
}

const EMPTY_MESH: MeshData = {
  positions: new Float32Array(),
  indices: new Uint32Array(),
  tags: new Uint16Array(),
};

export function buildSpec(
  k: Kernel,
  a: Arena,
  spec: SolidSpec,
  chordError = CHORD_ERROR.in,
): Solid {
  switch (spec.kind) {
    case "box": {
      const size: Vec3 = [
        spec.max[0] - spec.min[0],
        spec.max[1] - spec.min[1],
        spec.max[2] - spec.min[2],
      ];
      return a.own(k.translate(a.own(k.box(size)), spec.min));
    }
    case "cylinder": {
      const c = a.own(k.cylinder(spec.radius, spec.length, segmentsFor(spec.radius, chordError)));
      // Map +Z onto the requested axis, then move to origin.
      const m =
        spec.axis === "L"
          ? [0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1]
          : spec.axis === "W"
            ? [0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1]
            : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
      return a.own(k.translate(a.own(k.transform(c, m)), spec.origin));
    }
    case "union":
      return a.own(k.union(spec.parts.map((p) => buildSpec(k, a, p, chordError))));
    case "prism":
      return a.own(k.transform(a.own(k.extrude([spec.outline], spec.length)), spec.matrix));
    case "rod": {
      const d = new Vector3(...spec.to).sub(new Vector3(...spec.from));
      const len = d.length();
      const c = a.own(k.cylinder(spec.radius, len, segmentsFor(spec.radius, chordError)));
      const q = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), d.normalize());
      const m = new Matrix4().compose(new Vector3(...spec.from), q, new Vector3(1, 1, 1));
      return a.own(k.transform(c, m.elements));
    }
    case "trim":
      return a.own(k.trimByPlane(buildSpec(k, a, spec.spec, chordError), spec.normal, spec.offset));
  }
}

/** Run the pipeline. Never throws: a failing feature is skipped and reported [NFR-23]. */
export function evaluatePart(k: Kernel, inputs: EvalInputs): EvaluatedPart {
  const size = bodySize({ kind: inputs.part.kind, shape: inputs.part.shape } as PartDefinition);
  const errors: GeometryError[] = [];
  const tagTable = baseTagTable();
  const extL = (face: "L-" | "L+") =>
    inputs.contributions.reduce(
      (n, c) => n + c.extensions.filter((e) => e.face === face).reduce((m, e) => m + e.length, 0),
      0,
    );
  const overall = { L: size[0] + extL("L-") + extL("L+"), W: size[1], T: size[2] };

  return withArena(k, (a) => {
    let solid: Solid;
    try {
      const part = { kind: inputs.part.kind, shape: inputs.part.shape } as PartDefinition;
      solid =
        part.kind === "hardware"
          ? // Hardware: its catalog solids, in its box [HW-01].
            a.own(
              k.tag(
                a.own(
                  k.union(
                    hardwareSolids(part.shape.item, ...size).map((s) =>
                      buildSpec(k, a, s, inputs.chordError),
                    ),
                  ),
                ),
                TAG_BLANK,
              ),
            )
          : buildBlank(k, a, part, inputs.chordError);
    } catch (e) {
      errors.push({ feature: "blank", message: String(e) });
      return failed();
    }

    // 2. Joint additions (tenons, tongues).
    const nextTag = () => tagTable.length;
    inputs.contributions.forEach((c, index) => {
      if (!c.add.length) return;
      try {
        const tag = nextTag();
        const add = a.own(
          k.tag(a.own(k.union(c.add.map((s) => buildSpec(k, a, s, inputs.chordError)))), tag),
        );
        tagTable.push({ kind: "joint", index, role: "add" });
        solid = a.own(k.union([solid, add]));
      } catch (e) {
        errors.push({ feature: `joint ${index}`, message: String(e) });
      }
    });

    // 3. Tapers [SHAPE-03].
    inputs.part.shaping.forEach((op, index) => {
      if (op.type !== "taper") return;
      try {
        for (const p of taperPlanes(size, op))
          solid = a.own(k.trimByPlane(solid, p.normal, p.offset));
      } catch (e) {
        errors.push({ feature: `shaping ${index}`, message: String(e) });
      }
    });

    // 4. Edge cutters (roundover, chamfer), stopped at joints or by hand [SHAPE-01, SHAPE-02,
    //    SHAPE-08, SHAPE-09]; one subtract for all of them.
    const footprints = inputs.contributions.flatMap((c) => c.footprint ?? []);
    const shapers: Solid[] = [];
    inputs.part.shaping.forEach((op, index) => {
      if (op.type === "taper") return;
      if (op.type === "arc") {
        try {
          const outline = arcOutline(size, op, inputs.chordError);
          const tag = nextTag();
          const c = a.own(k.extrude([outline], size[2] + 2 * SHAPING_SKIN));
          shapers.push(a.own(k.tag(a.own(k.translate(c, [0, 0, -SHAPING_SKIN])), tag)));
          tagTable.push({ kind: "shaping", index });
        } catch (e) {
          errors.push({ feature: `shaping ${index}`, message: String(e) });
        }
        return;
      }
      if (op.type === "hole") {
        try {
          const tag = nextTag();
          for (const spec of holeSpecs(op, size))
            shapers.push(a.own(k.tag(buildSpec(k, a, spec, inputs.chordError), tag)));
          tagTable.push({ kind: "shaping", index });
        } catch (e) {
          errors.push({ feature: `shaping ${index}`, message: String(e) });
        }
        return;
      }
      if (op.type === "outline") {
        try {
          const tag = nextTag();
          for (const o of outlineCutters(op.points, size)) {
            const slab = a.own(k.extrude([o], size[2] + 2 * SHAPING_SKIN));
            const placed = a.own(k.translate(slab, [0, 0, -SHAPING_SKIN]));
            shapers.push(a.own(k.tag(placed, tag)));
          }
          tagTable.push({ kind: "shaping", index });
        } catch (e) {
          errors.push({ feature: `shaping ${index}`, message: String(e) });
        }
        return;
      }
      if (op.type === "raisedPanel") {
        try {
          const units = inputs.chordError < 0.01 ? "in" : "mm";
          const tag = nextTag();
          for (const c of raisedPanelCutters(size, op, units, inputs.chordError)) {
            const solidC = a.own(k.extrude([c.outline], c.length));
            shapers.push(a.own(k.tag(a.own(k.transform(solidC, c.matrix)), tag)));
          }
          tagTable.push({ kind: "shaping", index });
        } catch (e) {
          errors.push({ feature: `shaping ${index}`, message: String(e) });
        }
        return;
      }
      try {
        const r = edgeOpSize(op, size, inputs.chordError);
        const tag = nextTag();
        let any = false;
        for (const edge of op.edges) {
          const f = edgeFrame(edge);
          const profile = cutterProfile(op.type, r, inputs.chordError, size[f.j]);
          for (const [from, to] of stopIntervals(size, f, op.stops, footprints, r)) {
            const c = a.own(k.extrude([profile], to - from));
            shapers.push(
              a.own(k.tag(a.own(k.transform(c, edgeMatrix(size, f, from, to - from))), tag)),
            );
            any = true;
          }
        }
        if (any) tagTable.push({ kind: "shaping", index });
        else tagTable.push({ kind: "none" });
      } catch (e) {
        errors.push({ feature: `shaping ${index}`, message: String(e) });
      }
    });
    if (shapers.length) {
      try {
        solid = a.own(k.subtract(solid, shapers));
      } catch (e) {
        errors.push({ feature: "shaping", message: String(e) });
      }
    }

    // 5. Joint cuts, batched into one subtract.
    const cutters: Solid[] = [];
    inputs.contributions.forEach((c, index) => {
      if (!c.cut.length) return;
      try {
        const tag = nextTag();
        cutters.push(
          a.own(
            k.tag(a.own(k.union(c.cut.map((s) => buildSpec(k, a, s, inputs.chordError)))), tag),
          ),
        );
        tagTable.push({ kind: "joint", index, role: "cut" });
      } catch (e) {
        errors.push({ feature: `joint ${index}`, message: String(e) });
      }
    });
    if (cutters.length) {
      try {
        solid = a.own(k.subtract(solid, cutters));
      } catch (e) {
        errors.push({ feature: "joint cuts", message: String(e) });
      }
    }

    // 6. Mesh and measure.
    if (!k.isValid(solid) || k.isEmpty(solid)) {
      errors.push({ feature: "solid", message: "The part's geometry is not a valid solid." });
      return failed();
    }
    const mesh = k.toMesh(solid);
    classifyBlankFaces(
      mesh,
      inputs.part.kind === "cylinder"
        ? "round"
        : inputs.part.kind === "turned" ||
            inputs.part.kind === "profile" ||
            inputs.part.kind === "bentLam"
          ? "curved"
          : "box",
      size,
    );
    const b = k.bounds(solid);
    return {
      mesh,
      edges: featureEdges(mesh.positions, mesh.indices),
      tagTable,
      bbox: [b.min, b.max],
      volume: k.volume(solid),
      overall,
      errors,
    };
  });

  function failed(): EvaluatedPart {
    return {
      mesh: EMPTY_MESH,
      edges: new Float32Array(),
      tagTable,
      bbox: [
        [0, 0, 0],
        [size[0], size[1], size[2]],
      ],
      volume: 0,
      overall,
      errors,
    };
  }
}

/** Split blank triangles into named faces by their local normal. */
/**
 * Name the blank's triangles by the box face they lie on. A cylinder's round side, and any
 * triangle of a curved part (turned, profile) that isn't on the box, is surface.
 */
function classifyBlankFaces(
  mesh: MeshData,
  mode: "box" | "round" | "curved",
  size: readonly number[],
): void {
  const cylinder = mode === "round";
  const { positions: p, indices: ix, tags } = mesh;
  for (let t = 0; t < tags.length; t++) {
    if (tags[t] !== TAG_BLANK) continue;
    const a = (ix[t * 3] as number) * 3;
    const b = (ix[t * 3 + 1] as number) * 3;
    const c = (ix[t * 3 + 2] as number) * 3;
    const ux = (p[b] as number) - (p[a] as number);
    const uy = (p[b + 1] as number) - (p[a + 1] as number);
    const uz = (p[b + 2] as number) - (p[a + 2] as number);
    const vx = (p[c] as number) - (p[a] as number);
    const vy = (p[c + 1] as number) - (p[a + 1] as number);
    const vz = (p[c + 2] as number) - (p[a + 2] as number);
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const len = Math.hypot(n[0] as number, n[1] as number, n[2] as number) || 1;
    const abs = n.map((x) => Math.abs(x / len));
    const axis =
      (abs[0] as number) >= (abs[1] as number) && (abs[0] as number) >= (abs[2] as number)
        ? 0
        : (abs[1] as number) >= (abs[2] as number)
          ? 1
          : 2;
    if (cylinder && !(axis === 0 && (abs[0] as number) > 0.99)) {
      tags[t] = TAG_SURFACE;
      continue;
    }
    const sign = (n[axis] as number) > 0 ? "+" : "-";
    if (mode === "curved") {
      const on = sign === "+" ? (size[axis] ?? 0) : 0;
      const tol = 1e-4 * Math.max(1, ...size);
      const flat = (abs[axis] as number) > 0.999;
      const atFace = [a, b, c].every((v) => Math.abs((p[v + axis] as number) - on) < tol);
      if (!flat || !atFace) {
        tags[t] = TAG_SURFACE;
        continue;
      }
    }
    tags[t] = faceTag(`${"LWT"[axis]}${sign}` as never);
  }
}

export { FIRST_DYNAMIC_TAG };
