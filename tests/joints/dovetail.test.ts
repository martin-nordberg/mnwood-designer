import { beforeAll, describe, expect, test } from "bun:test";
import { addJoint } from "../../src/commands/jointCommands.ts";
import { createPart, moveBy, setJointParam } from "../../src/commands/partCommands.ts";
import { createModelStore, type ModelStore } from "../../src/commands/store.ts";
import type { Kernel } from "../../src/geometry/kernel/interface.ts";
import { createManifoldKernel } from "../../src/geometry/kernel/manifold.ts";
import { findContact } from "../../src/joints/contact.ts";
import { builtJoints, extensions, jointContributions } from "../../src/joints/contributions.ts";
import { dovetailSlope, layoutDovetails } from "../../src/joints/dovetail.ts";
import { jointState } from "../../src/joints/state.ts";
import { createEmptyModel } from "../../src/model/factory.ts";
import type { JointTypeId, Model, PartDefinition } from "../../src/model/types.ts";
import { GeometryService } from "../../src/worker/service.ts";

let kernel: Kernel;
beforeAll(async () => {
  kernel = await createManifoldKernel();
});

const S = Math.SQRT1_2;
const id = (m: Model, name: string) =>
  Object.values(m.instances).find((i) => i.name === name)?.id as string;

/**
 * A box corner: the front (pins) runs along X, 4 tall, its inner face at y = 3/4; the side
 * (tails) runs back from it along Y, flush with the front's end at x = 0.
 */
function corner(species = "cherry"): ModelStore {
  const m = createEmptyModel({ units: "in" });
  m.settings.fitClearance = 0;
  m.settings.defaultMaterial = { kind: "species", id: species };
  const store = createModelStore(m);
  store.dispatch(createPart, {
    kind: "board",
    name: "Front",
    shape: { length: 12, width: 4, thickness: 0.75 },
    placement: { position: [0, 0.75, 0], rotation: [S, 0, 0, S], mirrored: false },
  } as never);
  store.dispatch(createPart, {
    kind: "board",
    name: "Side",
    shape: { length: 9.25, width: 4, thickness: 0.75 },
    placement: { position: [0, 0.75, 0], rotation: [0.5, 0.5, 0.5, 0.5], mirrored: false },
  } as never);
  return store;
}

function dovetail(
  store: ModelStore,
  type: JointTypeId,
  params: Record<string, number | boolean> = {},
) {
  const m0 = store.current();
  const h = id(m0, "Front");
  const g = id(m0, "Side");
  const svc = new GeometryService(kernel, jointContributions);
  svc.init(m0);
  const vol = (x: string) => svc.partOf(x)?.part.volume ?? 0;
  const before = { host: vol(h), guest: vol(g) };
  const c = findContact(m0, h, g);
  if (!c.ok) throw new Error(c.reason);
  const r = store.dispatch(addJoint, {
    type,
    host: { inst: h, face: c.contact.hostFace },
    guest: { inst: g, face: c.contact.guestFace },
  });
  if (!r.ok) throw new Error(r.error);
  const joint = Object.values(store.current().joints).at(-1);
  if (!joint) throw new Error("no joint");
  for (const [key, value] of Object.entries(params))
    store.dispatch(setJointParam, { family: joint.familyId, key, value: { value } });
  const m = store.current();
  svc.init(m);
  const errors = [...(svc.partOf(h)?.part.errors ?? []), ...(svc.partOf(g)?.part.errors ?? [])];
  return {
    added: vol(g) - before.guest,
    cut: before.host - vol(h),
    state: jointState(m, joint),
    built: builtJoints(m).at(-1),
    g,
    model: m,
    errors,
  };
}

describe("dovetail layout [JOIN-T06]", () => {
  test("half pins at the edges, tails and pins alternating, measured at the tails' wide ends", () => {
    const l = layoutDovetails(0, 4, 0.75, { count: 2, slope: 8, halfPin: 0.375, pin: 0.25 });
    expect(l.tails).toEqual([
      [0.375, 1.875],
      [2.125, 3.625],
    ]);
    expect(l.taper).toBeCloseTo(0.75 / 8, 12);
  });

  test("too many tails for the width: as many as fit; none if even one won't", () => {
    const l = layoutDovetails(0, 4, 0.75, { count: 9, slope: 8, halfPin: 0.375, pin: 0.25 });
    expect(l.tails.length).toBeGreaterThan(0);
    expect(l.tails.length).toBeLessThan(9);
    expect(
      layoutDovetails(0, 0.8, 0.75, { count: 1, slope: 8, halfPin: 0.375, pin: 0.25 }).tails,
    ).toEqual([]);
  });

  test("slope: 1 in 8 for hardwood, 1 in 6 for softwood", () => {
    const def = (id: string) => ({ material: { kind: "species", id } }) as PartDefinition;
    expect(dovetailSlope(def("cherry"))).toBe(8);
    expect(dovetailSlope(def("white-pine"))).toBe(6);
  });
});

describe("dovetail joints [JOIN-T06, JOIN-T07a, JOIN-T07b]", () => {
  // count 2, half pins 3/8, pins 1/4 on 4″: tails 1 1/2 wide at their ends.
  const P = { count: 2, slope: 8, halfPin: 0.375, pin: 0.25 };
  const tailsVolume = (L: number, thick = 0.75) => 2 * thick * (1.5 - L / 8) * L;

  test("through: tails all the way through the front; sockets match; the side grows by the front", () => {
    const r = dovetail(corner(), "throughDovetail", P);
    expect(r.state.ok).toBe(true);
    expect(r.errors).toEqual([]);
    expect(r.added).toBeCloseTo(tailsVolume(0.75), 5);
    expect(r.cut).toBeCloseTo(tailsVolume(0.75), 5);
    const e = extensions(r.model, r.g);
    expect(e["L-"] + e["L+"]).toBeCloseTo(0.75, 9);
  });

  test("defaults follow the stock: 1 in 6 in pine", () => {
    const r = dovetail(corner("white-pine"), "throughDovetail");
    expect(r.built?.params.slope).toBe(6);
    expect(r.built?.params.count).toBeGreaterThanOrEqual(1);
  });

  test("half-blind: the tails stop a lap short of the front's face", () => {
    const r = dovetail(corner(), "halfBlindDovetail", { ...P, lap: 0.25 });
    expect(r.errors).toEqual([]);
    expect(r.added).toBeCloseTo(tailsVolume(0.5), 5);
    expect(r.cut).toBeCloseTo(tailsVolume(0.5), 5);
  });

  test("secret mitered: the outside corner is mitered and the tails are hidden", () => {
    const r = dovetail(corner(), "secretMiteredDovetail", { ...P, lap: 0.25 });
    expect(r.state.ok).toBe(true);
    expect(r.errors).toEqual([]);
    // The corner triangle (3/4 × 3/4 ÷ 2 × 4 tall) moves from the front to the side, plus hidden tails.
    const triangle = 0.75 * 0.75 * 0.5 * 4;
    expect(r.added).toBeGreaterThan(triangle);
    expect(r.cut).toBeGreaterThan(triangle);
    // What one gains the other loses (no clearance here).
    expect(r.added).toBeCloseTo(r.cut, 5);
  });
});

describe("splined miter [JOIN-T08]", () => {
  const triangle = 0.75 * 0.75 * 0.5 * 4;

  test("full-length spline: the corner mitered, a slot across the miter, one spline listed", () => {
    const r = dovetail(corner(), "splinedMiter", { thickness: 0.125, depth: 0.375 });
    expect(r.state.ok).toBe(true);
    expect(r.errors).toEqual([]);
    // The front loses the triangle and its part of the slot; the side gains the triangle less its part.
    expect(r.cut - r.added).toBeCloseTo(0.125 * 0.75 * 4, 5);
    expect(r.cut).toBeGreaterThan(triangle);
    expect(r.added).toBeLessThan(triangle);
    expect(r.built?.build.derived).toEqual([
      { kind: "spline", length: 4, width: 0.75, thickness: 0.125 },
    ]);
  });

  test("keys: kerfs across the outside corner, a key each", () => {
    const r = dovetail(corner(), "splinedMiter", {
      keys: true,
      keyCount: 2,
      keyDepth: 0.5625,
      thickness: 0.125,
    });
    expect(r.errors).toEqual([]);
    expect(r.cut - r.added).toBeCloseTo(2 * 0.125 * (0.5625 ** 2 / 2), 5);
    expect(r.built?.build.derived).toHaveLength(2);
    expect(r.built?.build.derived[0]).toMatchObject({ kind: "key" });
  });

  test("not at an outside corner: refused", () => {
    const store = corner();
    const m = store.current();
    const side = Object.values(m.instances).find((i) => i.name === "Side");
    if (!side) throw new Error();
    // Slide the side in from the end: no longer flush with the front's end.
    expect(store.dispatch(moveBy, { insts: [side.id], delta: [2, 0, 0] }).ok).toBe(true);
    const r = dovetail(store, "splinedMiter");
    expect(r.state.ok).toBe(false);
    expect(r.state.ok ? "" : r.state.reason).toMatch(/outside corner/);
  });
});
