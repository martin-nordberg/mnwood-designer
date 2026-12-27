/**
 * The document model (docs/design.md §5). Pure, serializable data: no classes, no methods.
 * All lengths are in the model's canonical unit (inches or millimeters); angles in degrees.
 */

import type { Units } from "./units.ts";

export type { Units };

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];
/** Column-major 4×4 affine matrix (16 numbers), the layout of Three.js `Matrix4.elements`. */
export type Affine = number[];

export type DefId = string;
export type InstId = string;
export type LinkGroupId = string;
export type JointId = string;
export type JointFamilyId = string;
export type AsmId = string;
export type ViewId = string;
export type ColorId = string;
export type DimKey = string;
export type DimId = string;
export type ShapingOpId = string;

// ---- Faces and edges ------------------------------------------------------------------------

/** Faces of a box-like part, named by local axis and side: L = grain, W = width, T = thickness. */
export type FaceName = "L-" | "L+" | "W-" | "W+" | "T-" | "T+";
export const FACE_NAMES: readonly FaceName[] = ["L-", "L+", "W-", "W+", "T-", "T+"];
export type Axis = "L" | "W" | "T";

/** The faces a taper can cut: the long faces [SHAPE-03]. */
export type TaperFace = "W-" | "W+" | "T-" | "T+";
/** An edge is named by its two faces, in L, W, T order (e.g. "W+T+", "L-W-"). */
export type EdgeName = `${FaceName}${FaceName}`;

// ---- Settings -------------------------------------------------------------------------------

export type DisplayFormat = "fraction" | "decimal";

export type MaterialRef =
  | { kind: "species"; id: string; quartersawn?: boolean }
  | { kind: "sheet"; id: string }
  | { kind: "nonwood"; id: string };

export interface ModelSettings {
  units: Units;
  display: DisplayFormat;
  /** Fraction denominator for general dimensions (e.g. 16), or decimal places in decimal mode. */
  precisionGeneral: number;
  /** Fraction denominator for joinery dimensions (e.g. 64). */
  precisionJoinery: number;
  /** MeasureInput slider stop and arrow step [MEAS-02..04]. */
  sliderStep: number;
  arrowStep: number;
  /** Rough-lumber allowances [OUT-12, R-5]. */
  allowances: { length: number; width: number; thickness: number };
  nominalThicknesses: number[];
  /** Model-wide opacity, 0..1 [VIEW-05]. */
  opacity: number;
  /** Dimension text size in CSS px [DIM-04]. */
  dimTextSize: number;
  /** Collision prevention off [COLL-07]. */
  sketchMode: boolean;
  defaultMaterial: MaterialRef;
  /** Joint fit clearance [JOIN-07]. */
  fitClearance: number;
  /** Shop moisture content range, % [GRAIN-03]. */
  humidityRange: [number, number];
  /** Rough-lumber waste factor, e.g. 0.2 for 20% [OUT-13]. */
  wasteFactor: number;
  /** Ease every part's edges by this much; 0 or absent is off [SHAPE-11]. */
  easeEdges?: number;
  /** Write gzip-compressed files (R-4). */
  compressOnSave: boolean;
}

// ---- Parts ----------------------------------------------------------------------------------

export type PartKind =
  "board" | "panel" | "cylinder" | "turned" | "profile" | "bentLam" | "solid" | "hardware";
/** The kinds the Create tools draw; hardware comes from its catalog, turned parts from Insert. */
export type CreatableKind = Exclude<PartKind, "hardware" | "turned" | "profile" | "bentLam">;
export type Grain = "L" | "W" | "none";

export interface BoardShape {
  /** Body length, shoulder to shoulder (§5.4); joints add extensions beyond L- and L+. */
  length: number;
  width: number;
  thickness: number;
}

export interface PanelShape extends BoardShape {
  banding: Partial<Record<FaceName, { thickness: number; material: MaterialRef }>>;
}

export interface CylinderShape {
  diameter: number;
  length: number;
}

/**
 * A turned part [PART-04]: a square blank `diameter` across, turned to `profile` except where
 * square sections are left for joinery. The profile is the diameter along the length, both as
 * fractions (x from 0 at L- to 1 at L+; y the turned diameter over the blank's), so it follows
 * the part when it's resized. Square sections are measured from L- and stay put.
 */
export interface TurnedShape extends CylinderShape {
  profile: Curve2D;
  squares: { from: number; to: number }[];
}

/**
 * A curved, extruded part [PART-05]: a closed outline in the L–W plane, cut through the
 * thickness (shaped sides, bracket feet, arched rails). The outline's points are fractions of
 * L and W, so it follows the part when it's resized; L × W × T is its blank.
 */
export interface ProfileShape extends BoardShape {
  outline: Curve2D;
}

/**
 * A bent lamination [PART-06]: plies glued up over a form, a band `stack` thick along `path`,
 * T tall. L × W is its plan; the path's points are fractions of the plan inside the band's
 * half-thickness, so it follows the part when it's resized.
 */
export interface BentLamShape extends BoardShape {
  path: Curve2D;
  stack: number;
  plies: number;
}

/** Tile, glass, metal plate [PART-08]. */
export type SolidShape = BoardShape;

/**
 * Generic hardware [HW-01]: a catalog item in one of its sizes, built from simple solids. The
 * L × W × T is the item's box, for placing and snapping.
 */
export interface HardwareShape extends BoardShape {
  item: string;
  size: string;
}

export type PartShape =
  | { kind: "board"; shape: BoardShape }
  | { kind: "panel"; shape: PanelShape }
  | { kind: "cylinder"; shape: CylinderShape }
  | { kind: "turned"; shape: TurnedShape }
  | { kind: "profile"; shape: ProfileShape }
  | { kind: "bentLam"; shape: BentLamShape }
  | { kind: "solid"; shape: SolidShape }
  | { kind: "hardware"; shape: HardwareShape };

export type Finish =
  | { kind: "natural" }
  | { kind: "paint"; colorId: ColorId }
  | { kind: "stain"; tint: string; strength: number };

export type ParamValue = { auto: true } | { value: number | string | boolean };

export type StopSpec =
  { autoAtJoints: true; clearance: number } | { autoAtJoints: false; start: number; end: number };

export const EDGE_OP_TYPES = ["roundover", "chamfer", "cove", "ogee", "bead", "bevel"] as const;
export type EdgeOpType = (typeof EDGE_OP_TYPES)[number];

/** A curve segment [PART-05, SHAPE-07]: a line, a 3-point arc, or a fair curve through points. */
export type CurveSeg =
  | { kind: "line"; to: Vec2 }
  | { kind: "arc"; via: Vec2; to: Vec2 }
  | { kind: "fair"; via: Vec2[]; to: Vec2 };

/** An open 2-D curve: a start point and segments, each from where the last one ended. */
export interface Curve2D {
  start: Vec2;
  segs: CurveSeg[];
}

/** The long faces an arc can be cut from [SHAPE-07]. */
export type ArcFace = "W-" | "W+";

export type ShapingOp =
  | {
      id: ShapingOpId;
      /**
       * Router-bit profiles along edges [SHAPE-01, SHAPE-02, SHAPE-04]; a bevel runs across
       * the part's full extent along the edge's second face, `size` in from the first
       * [SHAPE-05].
       */
      type: EdgeOpType;
      edges: EdgeName[];
      params: { size: ParamValue };
      stops: StopSpec;
    }
  | {
      id: ShapingOpId;
      type: "taper";
      /** 1, 2 or 4 faces among W-, W+, T-, T+ [SHAPE-03]. */
      faces: TaperFace[];
      startFrom: "L-" | "L+";
      /** Distance from `startFrom` where the taper begins. */
      startOffset: number;
      /** Size at the far end, across W and/or T. */
      endSize: { w?: number; t?: number };
    }
  | {
      id: ShapingOpId;
      /**
       * An arc (or any curve) cut from a long face, through the thickness [SHAPE-07]: arched
       * aprons and rails, cut-out feet. The curve is in the face's plane: x along the length
       * from the L- end, y into the part from the face. What lies between it and the face goes.
       */
      type: "arc";
      face: ArcFace;
      curve: Curve2D;
    }
  | {
      id: ShapingOpId;
      /**
       * A raised panel [SHAPE-06]: the field raised on `face`, falling over `bevel` to `edge`
       * thick at the panel's edges (to fit a groove), with a small `shoulder` at the field;
       * the fall is flat (bevel) or concave (cove).
       */
      type: "raisedPanel";
      face: "T+" | "T-";
      style: "bevel" | "cove";
      params: { bevel: ParamValue; edge: ParamValue; shoulder: ParamValue };
    }
  | {
      id: ShapingOpId;
      /**
       * The part cut to a convex polygon in its L–W plane, through its thickness (a hexagonal
       * panel). The blank stays the rectangle around it in the cut list.
       */
      type: "outline";
      points: Vec2[];
    }
  | {
      id: ShapingOpId;
      /**
       * A hole or cutout that isn't joinery [PART-15], bored into `face`: round (`size[0]` the
       * diameter) or rectangular (`size` across u and v), centered at `at` in the face's (u, v)
       * (see geometry/holes.ts), `depth` deep or through (null). `repeat` makes a row of them:
       * shelf-pin holes. A notch is a rectangle that runs off an edge.
       */
      type: "hole";
      face: FaceName;
      shape: "round" | "rect";
      at: Vec2;
      size: Vec2;
      depth: number | null;
      repeat?: { count: number; spacing: number; along: "u" | "v" };
    };

interface DefinitionBase {
  id: DefId;
  material: MaterialRef;
  grain: Grain;
  finish: Finish;
  shaping: ShapingOp[];
  roughStock?: { nominal?: number; allowance?: Partial<{ length: number; width: number }> };
  gluedUp?: { boards: number };
  /** Ease this part's edges by this much (0: not at all), instead of the model's [SHAPE-11]. */
  ease?: number;
  /** Sizes bound to an expression of model parameters [PARAM-05]. */
  exprs?: Partial<Record<"L" | "W" | "T", string>>;
  notes: string;
}

export type PartDefinition = DefinitionBase & PartShape;

export interface Placement {
  position: Vec3;
  rotation: Quat;
  mirrored: boolean;
}

export interface PartInstance {
  id: InstId;
  defId: DefId;
  name: string;
  label?: string;
  /** Used when the instance is not in a link group. */
  placement: Placement;
  /** placement = op ∘ group.base (§5.2). */
  link?: { groupId: LinkGroupId; op: Affine };
  opacity?: number;
  visible: boolean;
  locked: boolean;
  inCutList: boolean;
  allowOverlapWith?: InstId[];
  /** Position (relative to the UCS origin) bound to an expression of model parameters [PARAM-05]. */
  exprs?: Partial<Record<"x" | "y" | "z", string>>;
}

export interface LinkGroup {
  id: LinkGroupId;
  defId: DefId;
  base: Placement;
  kind: "translate" | "mirror" | "linear" | "polar" | "mixed";
}

// ---- Joints ---------------------------------------------------------------------------------

/** Every joint type, in the order the toolbar lists them. */
export const JOINT_TYPE_LIST = [
  "butt",
  "dowel",
  "mortiseTenon",
  "throughMortiseTenon",
  "looseTenon",
  "throughDovetail",
  "halfBlindDovetail",
  "secretMiteredDovetail",
  "splinedMiter",
  "dado",
  "groove",
  "rabbet",
  "miter",
  "halfLap",
  "miteredHalfLap",
  "bridle",
  "boxJoint",
  "tongueGroove",
  "slidingDovetail",
  "biscuit",
  "lockingRabbet",
  "drawbore",
  "tuskTenon",
  "copeStick",
  "pocketScrew",
  "knockDown",
  "bedBolt",
  "camLock",
] as const;
export type JointTypeId = (typeof JOINT_TYPE_LIST)[number];

export interface Joint {
  id: JointId;
  type: JointTypeId;
  familyId: JointFamilyId;
  /** Receiving part (mortise, dado, groove, rabbet). */
  host: { inst: InstId; face: FaceName };
  /** Inserted part (tenon, shelf end, panel edge). */
  guest: { inst: InstId; face: FaceName };
}

export interface JointFamily {
  id: JointFamilyId;
  type: JointTypeId;
  params: Record<string, ParamValue>;
  presetId?: string;
}

// ---- Organization, dimensions, views --------------------------------------------------------

export type ItemRef = { kind: "inst"; id: InstId } | { kind: "asm"; id: AsmId };

export interface Assembly {
  id: AsmId;
  name: string;
  children: ItemRef[];
  explode?: { factor: number };
}

export interface DimOverride {
  offset?: Vec2;
  deleted?: true;
}

export interface ManualDim {
  id: DimId;
  a: { inst: InstId; point: string };
  b: { inst: InstId; point: string };
  view: string;
  offset: number;
}

export type StandardViewName = "front" | "back" | "left" | "right" | "top" | "bottom";

export interface SavedView {
  id: ViewId;
  name: string;
  camera: {
    kind: StandardViewName | "iso" | "free";
    rotation: Quat;
    center: Vec3;
    unitsPerPx: number;
    /** Drawn in perspective (iso and free views only) [VIEW-01]. */
    perspective?: boolean;
    /** Perspective viewing distance, in model diameters. */
    distance?: number;
  };
  visibility: Record<InstId, boolean>;
  explode: number;
  xray: boolean;
  /** The view's section plane, if it had one [VIEW-09]. */
  section?: SectionPlane;
}

/**
 * A section plane [VIEW-09] (design §10.8): view state of one viewport, not part of the model.
 * Everything on the side `normal` points to is cut away.
 */
export interface SectionPlane {
  /** World; points toward the side that is cut away (the arrow). Unit length. */
  normal: Vec3;
  /** A point on the plane, world. */
  point: Vec3;
  /** The named face it follows, `offset` inward from it (against the face's outward normal). */
  ref?: { instId: InstId; face: FaceName; offset: number };
  /** Off keeps the plane, to turn it back on (Shift+S). */
  on: boolean;
  /** Only these parts are cut ("Selected parts only"); every part when absent. */
  scope?: InstId[];
  /** Draw the cut-away side as faint edges ("Show removed side"). */
  ghost: boolean;
  /** The face it followed went away; it stays where it was. */
  detached?: boolean;
}

export interface SheetView {
  id: string;
  source: StandardViewName | "iso" | ViewId;
  scale: number;
  position: Vec2;
  scope: "model" | AsmId | DefId;
  dimOverrides: Record<DimKey, DimOverride>;
  /** An exploded view, at this factor [OUT-05]. */
  explode?: number;
  /** Hide the hidden lines (they're dashed by default). */
  hideHidden?: boolean;
}

/**
 * Annotations placed on a sheet [DIM-11, DIM-12]: a manual dimension between two points of a
 * view (relative to the view's position, so it moves with it), or a note with an optional
 * leader (paper coordinates).
 */
export type SheetAnnotation =
  | { id: string; kind: "dim"; view: string; a: Vec2; b: Vec2; offset: number }
  | { id: string; kind: "note"; at: Vec2; text: string; leader?: Vec2 };

export interface Sheet {
  id: string;
  name: string;
  paper: string;
  orientation: "portrait" | "landscape";
  titleBlock: Record<string, string>;
  views: SheetView[];
  /** Show the parts table [OUT-02]. */
  partsTable?: boolean;
  annotations?: SheetAnnotation[];
}

export interface PaintColor {
  id: ColorId;
  palette: string;
  number: string;
  name: string;
  hex: string;
}

export interface StockInventory {
  boards: { species: string; thickness: number; length: number; width?: number; count: number }[];
  sheets: { material: string; thickness: number; length: number; width: number; count: number }[];
  kerf: number;
  /** How sheets are broken down: full-length rips first (the default) or crosscuts first. */
  sheetCuts?: "rip" | "crosscut";
}

// ---- Model ----------------------------------------------------------------------------------

export interface ModelMeta {
  title: string;
  description: string;
  notes: string;
  /** ISO 8601. */
  created: string;
  modified: string;
}

/** A named model parameter [PARAM-05]: its expression may use other parameters. */
export interface ModelParameter {
  name: string;
  expr: string;
}

export interface Model {
  id: string;
  meta: ModelMeta;
  settings: ModelSettings;
  /** Display and entry origin only [MODEL-02]. */
  ucsOrigin: Vec3;
  definitions: Record<DefId, PartDefinition>;
  instances: Record<InstId, PartInstance>;
  linkGroups: Record<LinkGroupId, LinkGroup>;
  jointFamilies: Record<JointFamilyId, JointFamily>;
  joints: Record<JointId, Joint>;
  assemblies: Record<AsmId, Assembly>;
  rootItems: ItemRef[];
  dimensions: { overrides: Record<DimKey, DimOverride>; manual: Record<DimId, ManualDim> };
  savedViews: Record<ViewId, SavedView>;
  sheets: Sheet[] | null;
  colors: Record<ColorId, PaintColor>;
  stock: StockInventory;
  parameters?: ModelParameter[];
}

export interface MnwdFile {
  format: "mnwd";
  formatVersion: number;
  appVersion: string;
  model: Model;
  thumbnail?: string;
}
