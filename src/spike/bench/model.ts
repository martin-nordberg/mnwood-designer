/**
 * Phase 0 bench model (plan task 0.7): a subset of the document model of docs/design.md §5, enough
 * for boards, linked mirrored copies and mortise-and-tenon joints. Phase 1 replaces these types
 * with the real model; the shape of the JSON is kept the same so the fixture stays useful.
 */

import { Matrix4, Quaternion, Vector3 } from "three";

export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];
export type FaceName = "L-" | "L+" | "W-" | "W+" | "T-" | "T+";
export type EdgeName = `${"W" | "T"}${"-" | "+"}${"W" | "T"}${"-" | "+"}`;
export type ParamValue = { auto: true } | { value: number };

export interface Placement {
  position: Vec3;
  rotation: Quat;
  mirrored: boolean;
}

export type ShapingOp =
  | {
      id: string;
      type: "taper";
      faces: FaceName[];
      startFrom: "L-" | "L+";
      startOffset: number;
      endSize: { w?: number; t?: number };
    }
  | { id: string; type: "roundover"; edges: EdgeName[]; params: { radius: ParamValue } };

export interface PartDefinition {
  id: string;
  kind: "board";
  shape: { length: number; width: number; thickness: number };
  material: { species: string };
  grain: "L";
  shaping: ShapingOp[];
  notes: string;
}

export interface PartInstance {
  id: string;
  defId: string;
  name: string;
  placement: Placement;
  link?: { groupId: string; op: number[] };
  visible: boolean;
  locked: boolean;
  inCutList: boolean;
}

export interface Joint {
  id: string;
  type: "mortiseTenon";
  familyId: string;
  host: { inst: string; face: FaceName };
  guest: { inst: string; face: FaceName };
}

export interface JointFamily {
  id: string;
  type: "mortiseTenon";
  params: { tenonThickness: ParamValue; tenonLength: ParamValue; shoulder: ParamValue };
}

export interface BenchModel {
  id: string;
  meta: { title: string; description: string; notes: string; created: string; modified: string };
  settings: {
    units: "in";
    display: "fraction";
    precisionGeneral: number;
    precisionJoinery: number;
  };
  ucsOrigin: Vec3;
  definitions: Record<string, PartDefinition>;
  instances: Record<string, PartInstance>;
  linkGroups: Record<
    string,
    { id: string; defId: string; base: Placement; kind: "mirror" | "translate" }
  >;
  jointFamilies: Record<string, JointFamily>;
  joints: Record<string, Joint>;
  assemblies: Record<
    string,
    { id: string; name: string; children: { kind: "inst" | "asm"; id: string }[] }
  >;
  rootItems: { kind: "inst" | "asm"; id: string }[];
}

export interface MnwdFile {
  format: "mnwd";
  formatVersion: number;
  appVersion: string;
  model: BenchModel;
}

/** World matrix = T(position) · R(rotation) · (mirrored ? S(-1,1,1) : I)  (design §5.2). */
export function placementMatrix(p: Placement): Matrix4 {
  const m = new Matrix4().compose(
    new Vector3(...p.position),
    new Quaternion(...p.rotation),
    new Vector3(p.mirrored ? -1 : 1, 1, 1),
  );
  return m;
}

/** Inverse of placementMatrix for rigid or mirrored matrices. */
export function matrixToPlacement(m: Matrix4): Placement {
  const mirrored = m.determinant() < 0;
  const lin = mirrored ? m.clone().multiply(new Matrix4().makeScale(-1, 1, 1)) : m.clone();
  const position = new Vector3();
  const rotation = new Quaternion();
  lin.decompose(position, rotation, new Vector3());
  const round = (x: number) => Math.round(x * 1e9) / 1e9 + 0; // + 0 turns -0 into 0
  return {
    position: [round(position.x), round(position.y), round(position.z)],
    rotation: [round(rotation.x), round(rotation.y), round(rotation.z), round(rotation.w)],
    mirrored,
  };
}

/** Deterministic 12-character base-36 IDs (design §5.7), from a seeded PRNG. */
function idMaker(seed: number) {
  let s = seed >>> 0;
  const next = () => {
    // mulberry32
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => {
    let id = "";
    for (let i = 0; i < 12; i++) id += Math.floor(next() * 36).toString(36);
    return id;
  };
}

const AUTO = { auto: true } as const;

interface Variant {
  width: number;
  depth: number;
  height: number;
}

const VARIANTS: Variant[] = [
  { width: 36, depth: 20, height: 29 },
  { width: 48, depth: 24, height: 30 },
  { width: 30, depth: 16, height: 26 },
  { width: 60, depth: 30, height: 29 },
  { width: 24, depth: 24, height: 22 },
  { width: 42, depth: 18, height: 34 },
];

/**
 * 36 tables (6 sizes × 6 linked copies), each with 4 mirrored legs, 4 aprons with mortise and
 * tenon joints and a 5-board top; plus 32 loose shelf boards. 500 boards, 288 joints.
 */
export function generateBench(): MnwdFile {
  const newId = idMaker(500);
  const leg = 1.75;
  const apronT = 0.75;
  const apronW = 4;
  const topT = 0.75;
  const topBoards = 5;
  const overhang = 1;

  const model: BenchModel = {
    id: newId(),
    meta: {
      title: "Benchmark: 500 boards",
      description: "Synthetic performance benchmark (docs/design.md §18).",
      notes: "",
      created: "2026-12-23T00:00:00.000Z",
      modified: "2026-12-23T00:00:00.000Z",
    },
    settings: { units: "in", display: "fraction", precisionGeneral: 16, precisionJoinery: 64 },
    ucsOrigin: [0, 0, 0],
    definitions: {},
    instances: {},
    linkGroups: {},
    jointFamilies: {},
    joints: {},
    assemblies: {},
    rootItems: [],
  };

  const addDef = (shape: PartDefinition["shape"], shaping: ShapingOp[] = []): string => {
    const id = newId();
    model.definitions[id] = {
      id,
      kind: "board",
      shape,
      material: { species: "white-oak" },
      grain: "L",
      shaping,
      notes: "",
    };
    return id;
  };
  const addInst = (
    defId: string,
    name: string,
    m: Matrix4,
    children: { kind: "inst"; id: string }[],
    link?: PartInstance["link"],
  ) => {
    const id = newId();
    model.instances[id] = {
      id,
      defId,
      name,
      placement: matrixToPlacement(m),
      visible: true,
      locked: false,
      inCutList: true,
    };
    if (link) (model.instances[id] as PartInstance).link = link;
    children.push({ kind: "inst", id });
    return id;
  };

  // Local axes: x = L (grain), y = W, z = T.
  // Leg: L → world Z, W → world X, T → world Y.
  const legBasis = new Matrix4().makeBasis(
    new Vector3(0, 0, 1),
    new Vector3(1, 0, 0),
    new Vector3(0, 1, 0),
  );
  // Side apron: L → world Y, W → world Z, T → world X.
  const sideBasis = new Matrix4().makeBasis(
    new Vector3(0, 1, 0),
    new Vector3(0, 0, 1),
    new Vector3(1, 0, 0),
  );
  // Front apron: L → world X, W → world −Z (top edge is W-), T → world Y.
  const frontBasis = new Matrix4().makeBasis(
    new Vector3(1, 0, 0),
    new Vector3(0, 0, -1),
    new Vector3(0, 1, 0),
  );
  // Top board: L → world X, W → world Y, T → world Z.
  const topBasis = new Matrix4();

  VARIANTS.forEach((v, vi) => {
    const legDef = addDef({ length: v.height - topT, width: leg, thickness: leg }, [
      {
        id: newId(),
        type: "taper",
        faces: ["W+", "T+"],
        startFrom: "L+",
        startOffset: apronW,
        endSize: { w: 1, t: 1 },
      },
    ]);
    const frontDef = addDef({ length: v.width - 2 * leg, width: apronW, thickness: apronT });
    const sideDef = addDef({ length: v.depth - 2 * leg, width: apronW, thickness: apronT });
    const topW = (v.depth + 2 * overhang) / topBoards;
    const topDef = addDef({ length: v.width + 2 * overhang, width: topW, thickness: topT }, [
      {
        id: newId(),
        type: "roundover",
        edges: ["W+T+", "W-T+"],
        params: { radius: { value: 0.25 } },
      },
    ]);
    const family = newId();
    model.jointFamilies[family] = {
      id: family,
      type: "mortiseTenon",
      params: { tenonThickness: AUTO, tenonLength: AUTO, shoulder: AUTO },
    };

    for (let copy = 0; copy < 6; copy++) {
      const ox = copy * 72;
      const oy = vi * 48;
      const asmId = newId();
      const children: { kind: "inst"; id: string }[] = [];
      const cx = ox + v.width / 2;
      const cy = oy + v.depth / 2;
      const mirrorX = new Matrix4()
        .makeTranslation(cx, 0, 0)
        .multiply(new Matrix4().makeScale(-1, 1, 1))
        .multiply(new Matrix4().makeTranslation(-cx, 0, 0));
      const mirrorY = new Matrix4()
        .makeTranslation(0, cy, 0)
        .multiply(new Matrix4().makeScale(1, -1, 1))
        .multiply(new Matrix4().makeTranslation(0, -cy, 0));
      const ops = [new Matrix4(), mirrorX, mirrorY, mirrorX.clone().multiply(mirrorY)];

      // Legs: linked mirrored copies of the front-left leg.
      const legBase = new Matrix4().makeTranslation(ox, oy, 0).multiply(legBasis);
      const groupId = newId();
      model.linkGroups[groupId] = {
        id: groupId,
        defId: legDef,
        base: matrixToPlacement(legBase),
        kind: "mirror",
      };
      const legs = ops.map((op, i) =>
        addInst(
          legDef,
          `Leg ${["FL", "FR", "BL", "BR"][i]}`,
          op.clone().multiply(legBase),
          children,
          {
            groupId,
            op: op.toArray(),
          },
        ),
      );
      const [fl, fr, bl, br] = legs as [string, string, string, string];

      // Aprons, outside faces flush with the legs' outside faces; top edge flush with the leg tops.
      const zTop = v.height - topT;
      const front = new Matrix4().makeTranslation(ox + leg, oy, zTop).multiply(frontBasis);
      const back = new Matrix4()
        .makeTranslation(ox + leg, oy + v.depth - apronT, zTop)
        .multiply(frontBasis);
      const left = new Matrix4().makeTranslation(ox, oy + leg, zTop - apronW).multiply(sideBasis);
      const right = new Matrix4()
        .makeTranslation(ox + v.width - apronT, oy + leg, zTop - apronW)
        .multiply(sideBasis);
      const aprons: [string, string, string][] = [
        [addInst(frontDef, "Front apron", front, children), fl, fr],
        [addInst(frontDef, "Back apron", back, children), bl, br],
        [addInst(sideDef, "Left apron", left, children), fl, bl],
        [addInst(sideDef, "Right apron", right, children), fr, br],
      ];
      for (const [apron, a, b] of aprons) {
        for (const [host, face] of [
          [a, "L-"],
          [b, "L+"],
        ] as const) {
          const id = newId();
          model.joints[id] = {
            id,
            type: "mortiseTenon",
            familyId: family,
            host: { inst: host, face: "W+" },
            guest: { inst: apron, face },
          };
        }
      }

      // Top: glued-up boards.
      for (let b = 0; b < topBoards; b++) {
        const m = new Matrix4()
          .makeTranslation(ox - overhang, oy - overhang + b * topW, zTop)
          .multiply(topBasis);
        addInst(topDef, `Top board ${b + 1}`, m, children);
      }

      model.assemblies[asmId] = { id: asmId, name: `Table ${vi + 1}.${copy + 1}`, children };
      model.rootItems.push({ kind: "asm", id: asmId });
    }
  });

  // Loose shelf boards on a rack.
  const shelfDef = addDef({ length: 72, width: 7.25, thickness: 0.75 });
  for (let i = 0; i < 32; i++) {
    const m = new Matrix4().makeTranslation(-90, (i % 16) * 9, Math.floor(i / 16) * 2);
    const id = newId();
    model.instances[id] = {
      id,
      defId: shelfDef,
      name: `Shelf board ${i + 1}`,
      placement: matrixToPlacement(m),
      visible: true,
      locked: false,
      inCutList: true,
    };
    model.rootItems.push({ kind: "inst", id });
  }

  return { format: "mnwd", formatVersion: 1, appVersion: "0.0.0", model };
}
