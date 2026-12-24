/**
 * The frame-and-panel generator (design §7.5) [JOIN-T22]: a command, not a joint type. From the
 * outer size it makes the stiles, rails and panel as parts in a new assembly, joins them (mortise
 * and tenon, cope and stick, or miters) and sets the panel in a groove with room to move. It's
 * then edited like any other set of parts.
 *
 * A polygon frame (the hexagonal trivet) is one member arrayed round the center, mitered at
 * every corner, around a panel cut to the polygon.
 *
 * The frame is laid out in its own 2-D coordinates: `a` across, `b` up, and `c` in from the
 * front. Standing (plane XZ, a door) the front faces −Y; lying (plane XY) it faces up.
 */

import type { Draft } from "immer";
import { Matrix4, Vector3 } from "three";
import { jointContact } from "../joints/overlap.ts";
import { matrixToPlacement } from "../model/transforms.ts";
import type {
  AsmId,
  EdgeName,
  InstId,
  ItemRef,
  JointTypeId,
  Model,
  ParamValue,
  Units,
  Vec2,
  Vec3,
} from "../model/types.ts";
import { createAssembly } from "./assemblyCommands.ts";
import { type CommandCtx, defineCommand } from "./command.ts";
import { addJoint } from "./jointCommands.ts";
import { arrayPolar } from "./linkCommands.ts";
import { addShaping, createPart } from "./partCommands.ts";

export type FrameCorners = "mortiseTenon" | "copeStick" | "miter";

export interface FrameAndPanelArgs {
  name?: string;
  /** A rectangle (a door) or a regular polygon (a trivet). */
  shape: "rect" | "polygon";
  /** Rectangle: outer width. Polygon: outer size across the flats. */
  width: number;
  /** Rectangle: outer height. */
  height: number;
  /** Polygon: how many sides. */
  sides: number;
  /** Stile width (a polygon's members). */
  stile: number;
  /** Rail width. */
  rail: number;
  thickness: number;
  corners: FrameCorners;
  panel: "flat" | "raised";
  panelThickness: number;
  groove: { width: number; depth: number };
  /** Room for the panel to move: its edge stops this short of the groove's bottom, all round. */
  gap: number;
  /** The panel's front this far in from the frame's front. Default: centered on the groove. */
  panelInset?: number;
  /** The frame's lower-left-front corner (a polygon's: of the square round it). */
  origin: Vec3;
  plane: "XZ" | "XY";
}

/** The generator's starting values: a 3/4″ (19 mm) frame on 2 1/4″ (57 mm) stiles. */
export function frameAndPanelDefaults(units: Units): FrameAndPanelArgs {
  const inch = units === "in";
  return {
    shape: "rect",
    width: inch ? 15 : 380,
    height: inch ? 20 : 500,
    sides: 6,
    stile: inch ? 2.25 : 57,
    rail: inch ? 2.25 : 57,
    thickness: inch ? 0.75 : 19,
    corners: "mortiseTenon",
    panel: "raised",
    panelThickness: inch ? 0.625 : 16,
    groove: { width: inch ? 0.25 : 6, depth: inch ? 0.375 : 10 },
    gap: inch ? 0.125 : 3,
    origin: [0, 0, 0],
    plane: "XZ",
  };
}

/** Why the values can't make a frame, if they can't. */
export function frameAndPanelProblem(a: FrameAndPanelArgs): string | undefined {
  const pos = [a.width, a.stile, a.thickness, a.panelThickness, a.groove.width, a.groove.depth];
  if (a.shape === "rect") pos.push(a.height, a.rail);
  if (pos.some((v) => !(v > 0))) return "The sizes must be greater than zero.";
  if (a.gap < 0 || a.gap >= a.groove.depth) return "The gap must be less than the groove's depth.";
  if (a.groove.width >= a.thickness) return "The groove must be narrower than the frame is thick.";
  if (a.groove.depth >= a.stile || (a.shape === "rect" && a.groove.depth >= a.rail))
    return "The groove must be shallower than the frame members are wide.";
  if (a.shape === "rect") {
    if (a.width <= 2 * a.stile || a.height <= 2 * a.rail)
      return "The stiles and rails leave no opening.";
  } else {
    if (!Number.isInteger(a.sides) || a.sides < 3 || a.sides > 12)
      return "A polygon frame has 3 to 12 sides.";
    if (a.width / 2 <= a.stile) return "The members leave no opening.";
    if (a.panel === "raised") return "Polygon frames take a flat panel.";
  }
  const inset = panelInset(a);
  const back = inset + a.panelThickness;
  const g0 = a.thickness / 2 - a.groove.width / 2;
  const g1 = a.thickness / 2 + a.groove.width / 2;
  if (a.panel === "flat" && (inset > g1 || back < g0))
    return "The panel must lie across the groove.";
  if (inset < -a.panelThickness) return "The panel stands clear of the frame.";
  return undefined;
}

/** The panel's front, in from the frame's front. */
function panelInset(a: FrameAndPanelArgs): number {
  if (a.panelInset !== undefined) return a.panelInset;
  const grooveBack = a.thickness / 2 + a.groove.width / 2;
  // A raised panel's back is flush with the groove's back: its edge fills the groove.
  if (a.panel === "raised") return grooveBack - a.panelThickness;
  return a.thickness / 2 - a.panelThickness / 2;
}

/** Frame coordinates (a, b, c) → world. */
function toWorld(a: FrameAndPanelArgs, p: Vec3): Vector3 {
  const [x, y, z] = a.origin;
  return a.plane === "XZ"
    ? new Vector3(x + p[0], y + p[2], z + p[1])
    : new Vector3(x + p[0], y + p[1], z + a.thickness - p[2]);
}
const dirWorld = (a: FrameAndPanelArgs, d: Vec3) =>
  toWorld(a, d)
    .sub(toWorld(a, [0, 0, 0]))
    .normalize();

interface Box2 {
  a: [number, number];
  b: [number, number];
  c: [number, number];
}

/**
 * A part's placement for a box in frame coordinates: L along `along` (a or b), T+ toward the
 * front. Returns the placement and the body's L × W × T.
 */
function placeBox(a: FrameAndPanelArgs, box: Box2, along: "a" | "b") {
  const eL = dirWorld(a, along === "a" ? [1, 0, 0] : [0, 1, 0]);
  const eT = dirWorld(a, [0, 0, -1]);
  const eW = new Vector3().crossVectors(eT, eL);
  const lo = toWorld(a, [box.a[0], box.b[0], box.c[0]]);
  const hi = toWorld(a, [box.a[1], box.b[1], box.c[1]]);
  const min = lo.clone().min(hi);
  const max = lo.clone().max(hi);
  const origin = new Vector3();
  for (const e of [eL, eW, eT])
    for (let k = 0; k < 3; k++) {
      const c = e.getComponent(k);
      if (Math.abs(c) > 0.5)
        origin.setComponent(k, c > 0 ? min.getComponent(k) : max.getComponent(k));
    }
  const ext = (e: Vector3) => Math.abs(max.clone().sub(min).dot(e));
  const m = new Matrix4().makeBasis(eL, eW, eT).setPosition(origin);
  return {
    placement: matrixToPlacement(m),
    size: [ext(eL), ext(eW), ext(eT)] as Vec3,
    eW,
  };
}

const v = (x: number | boolean): ParamValue => ({ value: x });

type Ctx = Parameters<(typeof createPart)["apply"]>[2];

/** Run another command's apply inside this one; its error stops the generator. */
function run<A>(
  cmd: { apply: (d: Draft<Model>, a: A, c: Ctx) => { error: string } | undefined },
  draft: Draft<Model>,
  args: A,
  ctx: Ctx,
) {
  const r = cmd.apply(draft, args, ctx);
  if (r && "error" in r) throw new Error(r.error);
}

function newPart(
  draft: Draft<Model>,
  ctx: Ctx,
  a: FrameAndPanelArgs,
  name: string,
  kind: "board" | "panel",
  box: Box2,
  along: "a" | "b",
  grain: "L" | "W" = "L",
) {
  const p = placeBox(a, box, along);
  const ids = { def: ctx.newId(), inst: ctx.newId() } as { def: never; inst: InstId };
  run(
    createPart,
    draft,
    {
      kind,
      name,
      shape:
        kind === "panel"
          ? { length: p.size[0], width: p.size[1], thickness: p.size[2], banding: {} }
          : { length: p.size[0], width: p.size[1], thickness: p.size[2] },
      placement: p.placement,
      grain,
      ids,
    } as never,
    ctx,
  );
  return { inst: ids.inst, def: ids.def as string, eW: p.eW };
}

/** Join two parts where they meet, sharing `family` once the first joint has made it. */
function join(
  draft: Draft<Model>,
  ctx: Ctx,
  type: JointTypeId,
  host: InstId,
  guest: InstId,
  family: { id?: string; params: Record<string, ParamValue> },
) {
  const c = jointContact(type, draft as Model, host, guest);
  if (!c.ok) throw new Error(c.reason);
  const ids = { joint: ctx.newId(), family: family.id ?? ctx.newId() };
  run(
    addJoint,
    draft,
    {
      type,
      host: { inst: host, face: c.contact.hostFace },
      guest: { inst: guest, face: c.contact.guestFace },
      family: family.id as never,
      ids: ids as never,
    },
    ctx,
  );
  if (!family.id) {
    family.id = ids.family;
    const f = draft.jointFamilies[ids.family as never];
    if (f) f.params = structuredClone(family.params);
  }
}

/** Instances made since `before`. */
const madeSince = (draft: Draft<Model>, before: Set<string>) =>
  Object.keys(draft.instances).filter((id) => !before.has(id)) as InstId[];

/** The polar copy of each of `insts` (180° or 360°/n about the frame's center). */
function polar(
  draft: Draft<Model>,
  ctx: Ctx,
  a: FrameAndPanelArgs,
  insts: InstId[],
  count: number,
  center: Vec2,
): InstId[][] {
  const before = new Set(Object.keys(draft.instances));
  run(
    arrayPolar,
    draft,
    {
      insts,
      count,
      center: toWorld(a, [center[0], center[1], 0]).toArray() as Vec3,
      axis: dirWorld(a, [0, 0, -1]).toArray() as Vec3,
      angle: 360,
    },
    ctx,
  );
  // Copies come in order: each source's copy 1, then copy 2, …
  const made = madeSince(draft, before);
  return insts.map((_, i) => made.filter((_, j) => j % insts.length === i));
}

export const frameAndPanel = defineCommand<FrameAndPanelArgs & { asm?: AsmId }>({
  id: "frame.create",
  label: (a) => `Create ${a.name ?? (a.shape === "rect" ? "frame and panel" : "polygon frame")}`,
  apply(draft, args, ctx: CommandCtx) {
    const problem = frameAndPanelProblem(args);
    if (problem) return { error: problem };
    try {
      const items =
        args.shape === "rect" ? rectFrame(draft, ctx, args) : polygonFrame(draft, ctx, args);
      run(
        createAssembly,
        draft,
        {
          items: items.map((id) => ({ kind: "inst", id }) as ItemRef),
          name: args.name ?? (args.shape === "rect" ? "Door" : "Frame"),
          id: args.asm,
        },
        ctx,
      );
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
    return undefined;
  },
});

function panelBox(a: FrameAndPanelArgs, ra: [number, number], rb: [number, number]): Box2 {
  const inset = panelInset(a);
  return { a: ra, b: rb, c: [inset, inset + a.panelThickness] };
}

/** The panel's groove joints' family: centered on the frame, with the gap. */
const grooveFamily = (a: FrameAndPanelArgs) => ({
  params: {
    width: v(a.groove.width),
    depth: v(a.groove.depth),
    gap: v(a.gap),
    centerOnHost: v(true),
  },
});

function rectFrame(draft: Draft<Model>, ctx: Ctx, a: FrameAndPanelArgs): InstId[] {
  const { width: W, height: H, stile: sw, rail: rw, thickness: t } = a;
  const full: [number, number] = [0, t];
  const mitered = a.corners === "miter";
  // Mitered members run corner to corner; otherwise the rails run between the stiles.
  const stile = newPart(draft, ctx, a, "Stile", "board", { a: [0, sw], b: [0, H], c: full }, "b");
  const rail = newPart(
    draft,
    ctx,
    a,
    "Rail",
    "board",
    { a: mitered ? [0, W] : [sw, W - sw], b: [0, rw], c: full },
    "a",
  );
  const [[stile2], [rail2]] = polar(draft, ctx, a, [stile.inst, rail.inst], 2, [W / 2, H / 2]) as [
    InstId[],
    InstId[],
  ];
  if (!stile2 || !rail2) throw new Error("The frame couldn't be copied.");
  const raised = a.panel === "raised";
  const panel = newPart(
    draft,
    ctx,
    a,
    "Panel",
    raised ? "board" : "panel",
    panelBox(a, [sw, W - sw], [rw, H - rw]),
    "b",
  );
  const stiles = [stile.inst, stile2];
  const rails = [rail.inst, rail2];
  // Corners.
  const corner: { type: JointTypeId; params: Record<string, ParamValue> } =
    a.corners === "mortiseTenon"
      ? {
          type: "mortiseTenon" as const,
          params: {
            thickness: v(a.groove.width),
            haunch: v(true),
            haunchDepth: v(a.groove.depth),
          },
        }
      : a.corners === "copeStick"
        ? {
            type: "copeStick" as const,
            params: {
              profile: v((t - a.groove.width) / 2),
              chamfered: v(false),
              grooveWidth: v(a.groove.width),
              grooveDepth: v(a.groove.depth),
              back: v(false),
            },
          }
        : { type: "miter" as const, params: {} };
  const family: { id?: string; params: Record<string, ParamValue> } = { params: corner.params };
  for (const s of stiles) for (const r of rails) join(draft, ctx, corner.type, s, r, family);
  // Cope and stick: the rails are sticked along their inner edges too.
  if (a.corners === "copeStick") {
    const up = dirWorld(a, [0, 1, 0]);
    const inner = rail.eW.dot(up) > 0 ? "W+" : "W-";
    run(
      addShaping,
      draft,
      {
        def: rail.def as never,
        op: {
          type: "roundover",
          edges: [`${inner}T+` as EdgeName],
          params: { size: v((t - a.groove.width) / 2) },
          stops: { autoAtJoints: false, start: 0, end: 0 },
        } as never,
      },
      ctx,
    );
  }
  // The panel in its groove all round.
  const groove = grooveFamily(a);
  for (const m of [...stiles, ...rails]) join(draft, ctx, "groove", m, panel.inst, groove);
  if (raised)
    run(
      addShaping,
      draft,
      {
        def: panel.def as never,
        op: {
          type: "raisedPanel",
          face: "T+",
          style: "bevel",
          params: { bevel: { auto: true }, edge: v(a.groove.width), shoulder: { auto: true } },
        } as never,
      },
      ctx,
    );
  return [stile.inst, stile2, rail.inst, rail2, panel.inst];
}

function polygonFrame(draft: Draft<Model>, ctx: Ctx, a: FrameAndPanelArgs): InstId[] {
  const n = a.sides;
  const ro = a.width / 2; // outer apothem
  const ri = ro - a.stile;
  const half = ro * Math.tan(Math.PI / n); // half the outer side
  const center: Vec2 = [ro / Math.cos(Math.PI / n), ro];
  const member = newPart(
    draft,
    ctx,
    a,
    "Frame side",
    "board",
    { a: [center[0] - half, center[0] + half], b: [0, a.stile], c: [0, a.thickness] },
    "a",
  );
  const copies = polar(draft, ctx, a, [member.inst], n, center)[0] ?? [];
  // Copies go round counter-clockwise seen from the front: each meets the next.
  const ring = [member.inst, ...copies];
  const miter: { id?: string; params: Record<string, ParamValue> } = { params: {} };
  for (let i = 0; i < n; i++)
    join(draft, ctx, "miter", ring[i] as InstId, ring[(i + 1) % n] as InstId, miter);
  // The panel: the polygon out to the groove less the gap, from a rectangular blank.
  const rp = ri + a.groove.depth - a.gap;
  const corners: Vec2[] = Array.from({ length: n }, (_, i) => {
    const t = -Math.PI / 2 + Math.PI / n + (2 * Math.PI * i) / n;
    const r = rp / Math.cos(Math.PI / n);
    return [center[0] + r * Math.cos(t), center[1] + r * Math.sin(t)];
  });
  const xs = corners.map((p) => p[0]);
  const ys = corners.map((p) => p[1]);
  const ra: [number, number] = [Math.min(...xs), Math.max(...xs)];
  const rb: [number, number] = [Math.min(...ys), Math.max(...ys)];
  const panel = newPart(draft, ctx, a, "Panel", "panel", panelBox(a, ra, rb), "a");
  // The outline in the panel's own L–W plane: L along a; W along the panel's eW.
  const up = dirWorld(a, [0, 1, 0]);
  const wUp = panel.eW.dot(up) > 0;
  const points = corners.map(([x, y]) => [x - ra[0], wUp ? y - rb[0] : rb[1] - y] as Vec2);
  run(
    addShaping,
    draft,
    { def: panel.def as never, op: { type: "outline", points } as never },
    ctx,
  );
  const groove = grooveFamily(a);
  for (const m of ring) join(draft, ctx, "groove", m, panel.inst, groove);
  return [...ring, panel.inst];
}
