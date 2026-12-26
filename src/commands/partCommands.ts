/**
 * Commands that edit parts (design §5.2, §6.2) [PROP-01, PROP-09, DUP-07]. Every command edits
 * through link groups: a size lives on the shared definition, and a move of one linked copy moves
 * the group's base so the pattern holds.
 */

import { current, type Draft, isDraft } from "immer";
import { Matrix4, Quaternion, Vector3 } from "three";
import { type HoleOp, holeProblem } from "../geometry/holes.ts";
import { lamProblem } from "../geometry/parts/bentLam.ts";
import { outlineProblem } from "../geometry/parts/profile.ts";
import { profileProblem } from "../geometry/parts/turned.ts";
import { isConvexOutline } from "../geometry/shaping.ts";
import { hardwareDims, hardwareItem, hardwareSize } from "../hardware/catalog.ts";
import {
  AXIS_INDEX,
  affineToMatrix,
  bodySize,
  matrixToPlacement,
  movedBase,
  oneAcross,
  placementMatrix,
  resolvedPlacement,
  transformedPlacement,
  translated,
} from "../model/transforms.ts";
import type {
  Axis,
  BentLamShape,
  Curve2D,
  DefId,
  EdgeOpType,
  InstId,
  JointFamilyId,
  Model,
  ParamValue,
  PartDefinition,
  PartInstance,
  Placement,
  Quat,
  ShapingOp,
  ShapingOpId,
  TurnedShape,
  Vec3,
} from "../model/types.ts";
import { type CommandError, defineCommand } from "./command.ts";

const nameOf = (m: Model, id: InstId) => m.instances[id]?.name ?? "part";
const missing = (what: string): CommandError => ({ error: `The ${what} no longer exists.` });

/** Set an instance's resolved placement, through its link group when it has one. */
export function setResolvedPlacement(
  draft: Draft<Model>,
  inst: Draft<PartInstance>,
  target: Placement,
): void {
  if (inst.link) {
    const group = draft.linkGroups[inst.link.groupId];
    if (group) {
      // placement = op · base  ⇒  base = op⁻¹ · placement
      const op = affineToMatrix(inst.link.op);
      group.base = matrixToPlacement(op.invert().multiply(placementMatrix(target)));
      return;
    }
  }
  inst.placement = target;
}

// ---- Size -----------------------------------------------------------------------------------

export interface SetSizeArgs {
  inst: InstId;
  axis: Axis;
  value: number;
  /** Which face stays put: the "-" face (default), the "+" face, or the center. */
  fixed?: "-" | "+" | "center";
}

function writeSize(def: Draft<PartDefinition>, axis: Axis, value: number): void {
  if (def.kind === "cylinder" || def.kind === "turned") {
    if (axis === "L") def.shape.length = value;
    else def.shape.diameter = value;
    return;
  }
  if (axis === "L") def.shape.length = value;
  else if (axis === "W") def.shape.width = value;
  else def.shape.thickness = value;
}

/** Change L, W or T (a cylinder's W and T are its diameter) [PROP-01, SEL-14]. */
export const setSize = defineCommand<SetSizeArgs>({
  id: "part.setSize",
  label: (a, m) => `Resize ${nameOf(m, a.inst)}`,
  apply(draft, args) {
    const inst = draft.instances[args.inst];
    const def = inst && draft.definitions[inst.defId];
    if (!inst || !def) return missing("part");
    if (inst.locked) return { error: `${inst.name} is locked.` }; // [SEL-22]
    if (!(args.value > 0) || !Number.isFinite(args.value))
      return { error: "A size must be greater than zero." };
    const before = bodySize(def as PartDefinition);
    const axes: Axis[] = oneAcross(def.kind) && args.axis !== "L" ? ["W", "T"] : [args.axis];
    const fixed = args.fixed ?? "-";
    writeSize(def, args.axis, args.value);
    if (fixed === "-") return undefined;
    // Keep the "+" face (or the center) where it was: shift the local origin in local terms, so
    // every linked copy shifts in its own frame [DUP-07.1].
    const shift = new Vector3();
    for (const a of axes) {
      const i = AXIS_INDEX[a];
      const d = (before[i] ?? 0) - args.value;
      shift.setComponent(i, fixed === "+" ? d : d / 2);
    }
    const local = new Matrix4().makeTranslation(shift.x, shift.y, shift.z);
    const shifted = (p: Placement) => matrixToPlacement(placementMatrix(p).multiply(local));
    // Every instance of the definition keeps its fixed face; each link group shifts once.
    const groups = new Set<string>();
    for (const other of Object.values(draft.instances)) {
      if (other.defId !== def.id) continue;
      const g = other.link && draft.linkGroups[other.link.groupId];
      if (g) {
        if (!groups.has(g.id)) g.base = shifted(g.base as Placement);
        groups.add(g.id);
      } else other.placement = shifted(other.placement as Placement);
    }
    return undefined;
  },
});

// ---- Placement ------------------------------------------------------------------------------

/** Put an instance's local origin at a world position [PROP-02]. */
export const moveTo = defineCommand<{
  inst: InstId;
  position: Vec3;
  /** Bind these coordinates to expressions of model parameters [PARAM-05]. */
  exprs?: Partial<Record<"x" | "y" | "z", string>>;
}>({
  id: "part.moveTo",
  label: (a, m) => `Move ${nameOf(m, a.inst)}`,
  apply(draft, args) {
    const inst = draft.instances[args.inst];
    if (!inst) return missing("part");
    if (!args.position.every(Number.isFinite)) return { error: "Position must be a number." };
    const now = resolvedPlacement(draft as Model, inst as PartInstance).position;
    const delta: Vec3 = [
      args.position[0] - now[0],
      args.position[1] - now[1],
      args.position[2] - now[2],
    ];
    const err = moveInstance(draft, inst, delta);
    if (err) return err;
    // An empty expression ends the binding (a number was typed).
    for (const [k, e] of Object.entries(args.exprs ?? {})) {
      const exprs: Record<string, string> = { ...inst.exprs };
      if (e) exprs[k] = e;
      else delete exprs[k];
      if (Object.keys(exprs).length) inst.exprs = exprs;
      else delete inst.exprs;
    }
    return undefined;
  },
});

function moveInstance(
  draft: Draft<Model>,
  inst: Draft<PartInstance>,
  delta: Vec3,
): undefined | CommandError {
  if (inst.locked) return { error: `${inst.name} is locked.` };
  // Moving a coordinate by hand ends its binding to an expression [PARAM-05].
  if (inst.exprs) {
    const exprs = { ...inst.exprs };
    delta.forEach((d, k) => {
      if (Math.abs(d) > 1e-12) delete exprs[(["x", "y", "z"] as const)[k] ?? "x"];
    });
    inst.exprs = Object.keys(exprs).length ? exprs : undefined;
    if (!inst.exprs) delete inst.exprs;
  }
  if (inst.link) {
    const group = draft.linkGroups[inst.link.groupId];
    if (group) {
      group.base = movedBase(group.base as Placement, inst.link.op, delta);
      return undefined;
    }
  }
  inst.placement = translated(inst.placement as Placement, delta);
  return undefined;
}

/** Move several instances by one world delta; each link group moves once. */
export const moveBy = defineCommand<{ insts: InstId[]; delta: Vec3 }>({
  id: "part.moveBy",
  label: (a, m) =>
    a.insts.length === 1 && a.insts[0]
      ? `Move ${nameOf(m, a.insts[0])}`
      : `Move ${a.insts.length} parts`,
  apply(draft, args) {
    const groups = new Set<string>();
    for (const id of args.insts) {
      const inst = draft.instances[id];
      if (!inst) return missing("part");
      if (inst.link) {
        if (groups.has(inst.link.groupId)) continue;
        groups.add(inst.link.groupId);
      }
      const err = moveInstance(draft, inst, args.delta);
      if (err) return err;
    }
    return undefined;
  },
});

/** Set the rotation, keeping the local origin in place [PROP-01, PART-11]. */
export const setRotation = defineCommand<{ inst: InstId; rotation: Quat }>({
  id: "part.setRotation",
  label: (a, m) => `Rotate ${nameOf(m, a.inst)}`,
  apply(draft, args) {
    const inst = draft.instances[args.inst];
    if (!inst) return missing("part");
    if (inst.locked) return { error: `${inst.name} is locked.` };
    const q = new Quaternion(...args.rotation).normalize();
    const now = resolvedPlacement(draft as Model, inst as PartInstance);
    setResolvedPlacement(draft, inst, { ...now, rotation: [q.x, q.y, q.z, q.w] });
    return undefined;
  },
});

/**
 * Rotate parts by `angle` (radians) about a world axis through `pivot` [PART-11]. Each link group
 * turns once, keeping its pattern (base' = op⁻¹ · R · op · base).
 */
export const rotateAbout = defineCommand<{
  insts: InstId[];
  axis: Vec3;
  angle: number;
  pivot: Vec3;
}>({
  id: "part.rotateAbout",
  label: (a, m) =>
    a.insts.length === 1 && a.insts[0]
      ? `Rotate ${nameOf(m, a.insts[0])}`
      : `Rotate ${a.insts.length} parts`,
  apply(draft, args) {
    if (!Number.isFinite(args.angle)) return { error: "The angle must be a number." };
    const axis = new Vector3(...args.axis);
    if (axis.lengthSq() < 1e-12) return { error: "No rotation axis." };
    const [px, py, pz] = args.pivot;
    const r = new Matrix4()
      .makeTranslation(px, py, pz)
      .multiply(new Matrix4().makeRotationAxis(axis.normalize(), args.angle))
      .multiply(new Matrix4().makeTranslation(-px, -py, -pz));
    const groups = new Set<string>();
    for (const id of args.insts) {
      const inst = draft.instances[id];
      if (!inst) return missing("part");
      if (inst.locked) return { error: `${inst.name} is locked.` };
      if (inst.link) {
        if (groups.has(inst.link.groupId)) continue;
        groups.add(inst.link.groupId);
      }
      const now = resolvedPlacement(draft as Model, inst as PartInstance);
      setResolvedPlacement(draft, inst, transformedPlacement(now, r));
    }
    return undefined;
  },
});

// ---- Attributes -----------------------------------------------------------------------------

export type InstanceChanges = Partial<
  Pick<PartInstance, "name" | "label" | "opacity" | "visible" | "locked" | "inCutList">
>;

function instanceLabel(c: InstanceChanges, name: string, n: number): string {
  const who = n === 1 ? name : `${n} parts`;
  if (c.name !== undefined) return `Rename ${name}`;
  if (c.visible !== undefined) return `${c.visible ? "Show" : "Hide"} ${who}`;
  if (c.locked !== undefined) return `${c.locked ? "Lock" : "Unlock"} ${who}`;
  if (c.inCutList !== undefined) return `${c.inCutList ? "Include" : "Exclude"} ${who} in cut list`;
  if ("opacity" in c) return `Change opacity of ${who}`;
  return `Edit ${who}`;
}

/** Edit per-instance attributes of one or more instances. `opacity: undefined` clears an override. */
export const updateInstances = defineCommand<{ insts: InstId[]; changes: InstanceChanges }>({
  id: "part.update",
  label: (a, m) => instanceLabel(a.changes, nameOf(m, a.insts[0] ?? ""), a.insts.length),
  apply(draft, args) {
    if (args.changes.name !== undefined && !args.changes.name.trim())
      return { error: "A part needs a name." };
    for (const id of args.insts) {
      const inst = draft.instances[id];
      if (!inst) return missing("part");
      for (const [k, v] of Object.entries(args.changes)) {
        if (v === undefined) delete (inst as Record<string, unknown>)[k];
        else (inst as Record<string, unknown>)[k] = v;
      }
    }
    return undefined;
  },
});

export type DefinitionChanges = Partial<
  Pick<
    PartDefinition,
    "material" | "grain" | "finish" | "notes" | "roughStock" | "ease" | "gluedUp"
  >
>;

/** Edit shared attributes of one or more definitions (material, grain, finish, notes). */
export const updateDefinitions = defineCommand<{ defs: DefId[]; changes: DefinitionChanges }>({
  id: "definition.update",
  label: (a) =>
    a.changes.material
      ? "Change material"
      : a.changes.grain
        ? "Change grain"
        : a.changes.notes !== undefined
          ? "Edit notes"
          : "gluedUp" in a.changes
            ? "Change glue-up"
            : "Edit part",
  apply(draft, args) {
    const g = args.changes.gluedUp;
    if (g && !(Number.isInteger(g.boards) && g.boards >= 2 && g.boards <= 50))
      return { error: "A glued-up panel is 2 to 50 boards." };
    for (const id of new Set(args.defs)) {
      const def = draft.definitions[id];
      if (!def) return missing("part");
      for (const [k, v] of Object.entries(args.changes)) {
        if (v === undefined) delete (def as Record<string, unknown>)[k];
        else (def as Record<string, unknown>)[k] = structuredClone(v);
      }
    }
    return undefined;
  },
});

// ---- Shaping ops and joints -----------------------------------------------------------------

type ShapingChanges = Partial<
  Omit<Extract<ShapingOp, { type: EdgeOpType }>, "id" | "type" | "params">
> &
  Partial<Omit<Extract<ShapingOp, { type: "taper" }>, "id" | "type">> &
  Partial<Omit<Extract<ShapingOp, { type: "arc" }>, "id" | "type">> &
  Partial<Omit<Extract<ShapingOp, { type: "raisedPanel" }>, "id" | "type" | "params">> &
  Partial<Omit<Extract<ShapingOp, { type: "outline" }>, "id" | "type">> &
  Partial<Omit<Extract<ShapingOp, { type: "hole" }>, "id" | "type" | "face">> & {
    params?: Record<string, ParamValue>;
  };

export const updateShaping = defineCommand<{
  def: DefId;
  op: ShapingOpId;
  changes: ShapingChanges;
}>({
  id: "shaping.update",
  label: () => "Edit shaping",
  apply(draft, args) {
    const def = draft.definitions[args.def];
    const op = def?.shaping.find((s) => s.id === args.op);
    if (!def || !op) return missing("shaping operation");
    if (op.type === "hole") {
      const next = {
        ...structuredClone(isDraft(op) ? current(op) : op),
        ...structuredClone(args.changes),
      } as HoleOp;
      const problem = holeProblem(next, bodySize(def));
      if (problem) return { error: problem };
      if ("repeat" in args.changes && !args.changes.repeat) delete (op as Partial<HoleOp>).repeat;
    }
    Object.assign(op, structuredClone(args.changes));
    if (op.type === "hole" && !op.repeat) delete (op as Partial<HoleOp>).repeat;
    return undefined;
  },
});

/** A shaping op as the Shape tool makes it, before it has an ID. */
export type NewShapingOp = ShapingOp extends infer T
  ? T extends unknown
    ? Omit<T, "id">
    : never
  : never;

/**
 * Add a shaping op to a definition (so every linked copy gets it) [SHAPE-01..03, SHAPE-14]. An
 * edge op of the same type and size takes the new edges instead of making another op; likewise
 * a taper from the same end takes another face.
 */
export const addShaping = defineCommand<{ def: DefId; op: NewShapingOp; id?: ShapingOpId }>({
  id: "shaping.add",
  label: (a) => `Add ${a.op.type}`,
  apply(draft, args, ctx) {
    const def = draft.definitions[args.def];
    if (!def) return missing("part");
    const op = args.op;
    if (op.type === "taper") {
      if (oneAcross(def.kind)) return { error: "Tapers are for square parts." };
      const same = def.shaping.find((s) => s.type === "taper" && s.startFrom === op.startFrom);
      if (same?.type === "taper") {
        for (const f of op.faces) if (!same.faces.includes(f)) same.faces.push(f);
        Object.assign(same.endSize, op.endSize);
        return undefined;
      }
    } else if (op.type === "arc") {
      if (def.kind !== "board" && def.kind !== "panel")
        return { error: "Arcs are cut from boards and panels." };
    } else if (op.type === "raisedPanel") {
      if (def.kind !== "board" && def.kind !== "panel")
        return { error: "Raised panels are boards or panels." };
      // One raised field per part: a new one replaces the old.
      const i = def.shaping.findIndex((s) => s.type === "raisedPanel");
      if (i >= 0) def.shaping.splice(i, 1);
    } else if (op.type === "hole") {
      if (oneAcross(def.kind) || def.kind === "hardware")
        return { error: "Holes are for boards, panels and solids." };
      const problem = holeProblem(op, bodySize(def));
      if (problem) return { error: problem };
    } else if (op.type === "outline") {
      if (def.kind !== "board" && def.kind !== "panel" && def.kind !== "solid")
        return { error: "Outlines are cut from boards, panels and solids." };
      if (!isConvexOutline(op.points))
        return { error: "An outline is a convex polygon of three or more corners." };
      const i = def.shaping.findIndex((s) => s.type === "outline");
      if (i >= 0) def.shaping.splice(i, 1);
    } else {
      const same = def.shaping.find(
        (s) => s.type === op.type && JSON.stringify(s.params) === JSON.stringify(op.params),
      );
      if (same && "edges" in same) {
        for (const e of op.edges) if (!same.edges.includes(e)) same.edges.push(e);
        return undefined;
      }
    }
    def.shaping.push({ ...structuredClone(op), id: args.id ?? ctx.newId() } as Draft<ShapingOp>);
    return undefined;
  },
});

export const removeShaping = defineCommand<{ def: DefId; op: ShapingOpId }>({
  id: "shaping.remove",
  label: (a, m) =>
    `Remove ${m.definitions[a.def]?.shaping.find((s) => s.id === a.op)?.type ?? "shaping"}`,
  apply(draft, args) {
    const def = draft.definitions[args.def];
    const i = def?.shaping.findIndex((s) => s.id === args.op) ?? -1;
    if (!def || i < 0) return missing("shaping operation");
    def.shaping.splice(i, 1);
    return undefined;
  },
});

/** Pin a joint parameter, or put it back on auto [JOIN-02, PROP-03]. Shared by the family [DUP-08]. */
export const setJointParam = defineCommand<{
  family: JointFamilyId;
  key: string;
  value: ParamValue;
}>({
  id: "joint.setParam",
  label: () => "Edit joint",
  apply(draft, args) {
    const family = draft.jointFamilies[args.family];
    if (!family) return missing("joint");
    family.params[args.key] = structuredClone(args.value);
    delete family.presetId; // no longer the preset as saved
    return undefined;
  },
});

/** Apply a joint preset [JOIN-11]: its pinned values, everything else automatic. */
export const applyJointPreset = defineCommand<{
  family: JointFamilyId;
  presetId: string;
  name: string;
  params: Record<string, ParamValue>;
}>({
  id: "joint.applyPreset",
  label: (a) => `Apply preset ${a.name}`,
  apply(draft, args) {
    const family = draft.jointFamilies[args.family];
    if (!family) return missing("joint");
    const params: Record<string, ParamValue> = {};
    for (const key of Object.keys(family.params)) params[key] = { auto: true };
    Object.assign(params, structuredClone(args.params));
    family.params = params;
    family.presetId = args.presetId;
    return undefined;
  },
});

export const resetJointParams = defineCommand<{ family: JointFamilyId }>({
  id: "joint.reset",
  label: () => "Reset joint to defaults",
  apply(draft, args) {
    const family = draft.jointFamilies[args.family];
    if (!family) return missing("joint");
    for (const key of Object.keys(family.params)) family.params[key] = { auto: true };
    delete family.presetId;
    return undefined;
  },
});

// ---- Create ---------------------------------------------------------------------------------

export type NewPart = PartShapeArgs & {
  name?: string;
  material?: PartDefinition["material"];
  grain?: PartDefinition["grain"];
  placement: Placement;
};
type PartShapeArgs = Pick<PartDefinition, "kind" | "shape">;

const KIND_NAMES: Record<PartDefinition["kind"], string> = {
  board: "Board",
  panel: "Panel",
  cylinder: "Dowel",
  turned: "Turning",
  profile: "Shaped part",
  bentLam: "Lamination",
  solid: "Tile",
  hardware: "Hardware",
};

/** "Board 3": the next unused number for a base name [PART-10]. */
export function nextName(model: Model, base: string): string {
  const used = new Set(Object.values(model.instances).map((i) => i.name));
  // "Shelf" already there: its copies are "Shelf 2", "Shelf 3"…
  for (let n = used.has(base) ? 2 : 1; ; n++) if (!used.has(`${base} ${n}`)) return `${base} ${n}`;
}

/** Create a part: a new definition and one instance at the top level [SEL-01..07]. */
export const createPart = defineCommand<NewPart & { ids?: { def: DefId; inst: InstId } }>({
  id: "part.create",
  label: (a) => `Create ${a.name ?? KIND_NAMES[a.kind].toLowerCase()}`,
  apply(draft, args, ctx) {
    const sizes = Object.values(args.shape).filter((v) => typeof v === "number");
    if (sizes.some((v) => !(v > 0))) return { error: "A part's sizes must be greater than zero." };
    const defId = args.ids?.def ?? ctx.newId();
    const instId = args.ids?.inst ?? ctx.newId();
    const material =
      args.material ??
      (args.kind === "panel"
        ? { kind: "sheet" as const, id: "baltic-birch" }
        : args.kind === "solid"
          ? { kind: "nonwood" as const, id: "ceramic-tile" }
          : { ...draft.settings.defaultMaterial });
    const grain =
      args.grain ??
      (args.kind === "solid" ||
      args.kind === "hardware" ||
      (args.kind === "panel" && material.id === "mdf")
        ? "none"
        : "L");
    draft.definitions[defId] = {
      id: defId,
      kind: args.kind,
      // A panel starts with no edge banding [PART-03].
      shape: { ...(args.kind === "panel" ? { banding: {} } : {}), ...structuredClone(args.shape) },
      material,
      grain,
      finish: { kind: "natural" },
      shaping: [],
      notes: "",
    } as PartDefinition;
    draft.instances[instId] = {
      id: instId,
      defId,
      name: args.name ?? nextName(draft as Model, KIND_NAMES[args.kind]),
      placement: structuredClone(args.placement),
      visible: true,
      locked: false,
      // Hardware goes in the hardware list instead [HW-03].
      inCutList: args.kind !== "hardware",
    };
    draft.rootItems.push({ kind: "inst", id: instId });
    return undefined;
  },
});

/** Change a hardware part to another of its item's sizes (every linked copy) [HW-01]. */
export const setHardwareSize = defineCommand<{ def: DefId; size: string }>({
  id: "hardware.size",
  label: () => "Change hardware size",
  apply(draft, args) {
    const def = draft.definitions[args.def];
    if (def?.kind !== "hardware") return missing("hardware");
    const item = hardwareItem(def.shape.item);
    const size = item && hardwareSize(item, args.size);
    if (!item || !size) return { error: "That size isn't in the catalog." };
    const [length, width, thickness] = hardwareDims(item, size, draft.settings.units);
    Object.assign(def.shape, { size: size.id, length, width, thickness });
    return undefined;
  },
});

/** Change a turned part's profile or square sections (every linked copy) [PART-04]. */
export const setTurning = defineCommand<{
  def: DefId;
  changes: Partial<Pick<TurnedShape, "profile" | "squares">>;
}>({
  id: "part.setTurning",
  label: (a) => (a.changes.profile ? "Edit turning profile" : "Edit square sections"),
  apply(draft, args) {
    const def = draft.definitions[args.def];
    if (def?.kind !== "turned") return missing("turned part");
    const { profile, squares } = args.changes;
    if (profile) {
      const problem = profileProblem(profile);
      if (problem) return { error: problem };
      def.shape.profile = structuredClone(profile);
    }
    if (squares) {
      if (squares.some((s) => !(s.from >= 0) || !(s.to > s.from)))
        return { error: "A square section runs from one point to a farther one along the part." };
      def.shape.squares = structuredClone(squares).sort((a, b) => a.from - b.from);
    }
    return undefined;
  },
});

/** Change a shaped part's outline (every linked copy) [PART-05]. */
export const setOutline = defineCommand<{ def: DefId; outline: Curve2D }>({
  id: "part.setOutline",
  label: () => "Edit outline",
  apply(draft, args) {
    const def = draft.definitions[args.def];
    if (def?.kind !== "profile") return missing("shaped part");
    const problem = outlineProblem(args.outline);
    if (problem) return { error: problem };
    def.shape.outline = structuredClone(args.outline);
    return undefined;
  },
});

/** Change a bent lamination's path, stack thickness or plies (every linked copy) [PART-06]. */
export const setLamination = defineCommand<{
  def: DefId;
  changes: Partial<Pick<BentLamShape, "path" | "stack" | "plies">>;
}>({
  id: "part.setLamination",
  label: (a) => (a.changes.path ? "Edit lamination path" : "Edit lamination"),
  apply(draft, args) {
    const def = draft.definitions[args.def];
    if (def?.kind !== "bentLam") return missing("bent lamination");
    const now = isDraft(def.shape) ? current(def.shape) : def.shape;
    const next = { ...now, ...args.changes } as BentLamShape;
    const problem = lamProblem(next);
    if (problem) return { error: problem };
    Object.assign(def.shape, structuredClone(args.changes));
    return undefined;
  },
});
