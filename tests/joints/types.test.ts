import { beforeAll, describe, expect, test } from "bun:test";
import { demoTable } from "../../src/app/demo.ts";
import { addJoint } from "../../src/commands/jointCommands.ts";
import { createPart, setJointParam } from "../../src/commands/partCommands.ts";
import { createModelStore, type ModelStore } from "../../src/commands/store.ts";
import type { Kernel } from "../../src/geometry/kernel/interface.ts";
import { createManifoldKernel } from "../../src/geometry/kernel/manifold.ts";
import { findContact } from "../../src/joints/contact.ts";
import { builtJoints, extensions, jointContributions } from "../../src/joints/contributions.ts";
import { createEmptyModel } from "../../src/model/factory.ts";
import type { JointTypeId, Model } from "../../src/model/types.ts";
import { GeometryService } from "../../src/worker/service.ts";

let kernel: Kernel;
beforeAll(async () => {
  kernel = await createManifoldKernel();
});

const id = (m: Model, name: string) =>
  Object.values(m.instances).find((i) => i.name === name)?.id as string;
const S = Math.SQRT1_2;

/** Join `guest` to `host` with `type`; returns the volumes before and after, and the joint. */
function join(
  store: ModelStore,
  type: JointTypeId,
  host: string,
  guest: string,
  params: Record<string, number | boolean> = {},
) {
  const m0 = store.current();
  const h = id(m0, host);
  const g = id(m0, guest);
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
  svc.init(store.current());
  const after = { host: vol(h), guest: vol(g) };
  const part = (x: string) => svc.partOf(x)?.part;
  return {
    before,
    after,
    joint,
    h,
    g,
    part,
    errors: [...(part(h)?.errors ?? []), ...(part(g)?.errors ?? [])],
  };
}

/** A case side lying flat (30 × 12 × 3/4) with a 3/4 shelf standing on it at x 10..10.75. */
function caseSide(shelfAt = 10, shelfWidth = 11) {
  const m = createEmptyModel({ units: "in" });
  m.settings.fitClearance = 0;
  const store = createModelStore(m);
  store.dispatch(createPart, {
    kind: "board",
    name: "Side",
    shape: { length: 30, width: 12, thickness: 0.75 },
    placement: { position: [0, 0, 0], rotation: [0, 0, 0, 1], mirrored: false },
  } as never);
  // The shelf's length runs up (local X → world Z); its thickness runs along −X.
  store.dispatch(createPart, {
    kind: "board",
    name: "Shelf",
    shape: { length: 10, width: shelfWidth, thickness: 0.75 },
    placement: { position: [shelfAt + 0.75, 0, 0.75], rotation: [0, -S, 0, S], mirrored: false },
  } as never);
  return store;
}

describe("joint geometry [JOIN-T01..T03, JOIN-T09..T11]", () => {
  test("butt: nothing added or cut", () => {
    const store = createModelStore(demoTable());
    const r = join(store, "butt", "Leg 2", "Front apron");
    expect(r.after).toEqual(r.before);
  });

  test("mortise and tenon: the tenon's volume is added to the apron and cut from the leg (with clearance)", () => {
    const store = createModelStore(demoTable());
    const k = store.current().settings.fitClearance;
    const r = join(store, "mortiseTenon", "Leg 2", "Front apron");
    expect(r.errors).toEqual([]);
    const tenon = 0.25 * 3.25 * 1.125;
    expect(r.after.guest - r.before.guest).toBeCloseTo(tenon, 6);
    expect(r.before.host - r.after.host).toBeCloseTo((0.25 + k) * (3.25 + k) * (1.125 + k), 6);
    // The apron's overall length grows by the tenon; the body doesn't.
    const e = extensions(store.current(), r.g);
    expect(e["L-"] + e["L+"]).toBeCloseTo(1.125, 9);
    expect(r.part(r.g)?.overall.L).toBeCloseTo(16.5 + 1.125, 9);
  });

  test("a haunch fills the top shoulder, a haunch depth deep", () => {
    const store = createModelStore(demoTable());
    const k = store.current().settings.fitClearance;
    const r = join(store, "mortiseTenon", "Leg 2", "Front apron", {
      haunch: true,
      haunchDepth: 0.375,
    });
    const tenon = 0.25 * 3.25 * 1.125;
    const haunch = 0.25 * 0.375 * 0.375; // 3/8 shoulder × 3/8 deep
    expect(r.after.guest - r.before.guest).toBeCloseTo(tenon + haunch, 6);
    // The haunch's mortise runs out through the leg's top: its own clearance doesn't add there.
    expect(r.before.host - r.after.host).toBeGreaterThan((0.25 + k) * (3.25 + k) * (1.125 + k));
    // It sits at the top: the apron's highest point is still 27.25 (nothing added above).
    const b = r.part(r.g)?.bbox;
    expect(b && Math.max(b[1][0], b[1][1], b[1][2])).toBeLessThan(16.5 + 1.125 + 1e-6);
  });

  test("through tenon: through the leg and 1/8 proud; the mortise goes right through [JOIN-T04]", () => {
    const store = createModelStore(demoTable());
    const k = store.current().settings.fitClearance;
    const r = join(store, "throughMortiseTenon", "Leg 2", "Front apron", { chamfer: 0 });
    expect(r.errors).toEqual([]);
    const len = 1.75 + 0.125;
    expect(r.after.guest - r.before.guest).toBeCloseTo(0.25 * 3.25 * len, 6);
    expect(r.before.host - r.after.host).toBeCloseTo((0.25 + k) * (3.25 + k) * 1.75, 6);
    const e = extensions(store.current(), r.g);
    expect(e["L-"] + e["L+"]).toBeCloseTo(len, 9);
  });

  test("through tenon: the end is chamfered all round", () => {
    const store = createModelStore(demoTable());
    const plain = 0.25 * 3.25 * (1.75 + 0.125);
    const r = join(store, "throughMortiseTenon", "Leg 2", "Front apron", { chamfer: 0.0625 });
    expect(r.errors).toEqual([]);
    const c = 0.0625;
    // Four 45° chamfers: c²/2 along each edge, less the corner overlaps (c³ terms).
    const removed = plain - (r.after.guest - r.before.guest);
    expect(removed).toBeGreaterThan(c * c * (3.25 + 0.25) - 4 * c ** 3);
    expect(removed).toBeLessThan(c * c * (3.25 + 0.25));
  });

  test("wedged through tenon: the mortise flares, the tenon fills it, two wedges listed", () => {
    const store = createModelStore(demoTable());
    const k = store.current().settings.fitClearance;
    const f = 0.0625;
    const r = join(store, "throughMortiseTenon", "Leg 2", "Front apron", {
      chamfer: 0,
      wedges: true,
      flare: f,
    });
    expect(r.errors).toEqual([]);
    const D = 1.75;
    expect(r.after.guest - r.before.guest).toBeCloseTo(
      0.25 * (3.25 + f) * D + 0.25 * (3.25 + 2 * f) * 0.125,
      5,
    );
    expect(r.before.host - r.after.host).toBeCloseTo((0.25 + k) * (3.25 + k + f) * D, 5);
    const built = builtJoints(store.current()).at(-1);
    expect(built?.build.derived).toHaveLength(2);
    expect(built?.build.derived[0]).toMatchObject({ kind: "wedge", width: 0.25 });
  });

  test("loose tenon: Domino presets, a round-ended slot in each part, tenons listed [JOIN-T05]", () => {
    const store = createModelStore(demoTable());
    const k = store.current().settings.fitClearance;
    const r = join(store, "looseTenon", "Leg 2", "Front apron");
    expect(r.errors).toEqual([]);
    const built = builtJoints(store.current()).at(-1);
    const mm = 1 / 25.4;
    expect(built?.params).toMatchObject({ count: 2 });
    expect(built?.params.thickness).toBeCloseTo(6 * mm, 9);
    expect(built?.params.width).toBeCloseTo(20 * mm, 9);
    expect(built?.params.length).toBeCloseTo(40 * mm, 9);
    expect(built?.build.derived).toHaveLength(2);
    expect(built?.build.derived[0]).toMatchObject({ kind: "looseTenon" });
    // Two slots, each (w − t) straight plus a circle of the thickness, half the length deep.
    const t = 6 * mm + k;
    const area = (20 * mm + k - t) * t + Math.PI * (t / 2) ** 2;
    const slot = area * (20 * mm + k);
    expect((r.before.host - r.after.host) / (2 * slot)).toBeCloseTo(1, 1);
    expect((r.before.guest - r.after.guest) / (2 * slot)).toBeCloseTo(1, 1);
    // Nothing is added: the apron's length doesn't change.
    expect(extensions(store.current(), r.g)).toEqual({ "L-": 0, "L+": 0 });
  });

  test("dowel: two holes in each part, a stock dowel each", () => {
    const store = createModelStore(demoTable());
    const k = store.current().settings.fitClearance;
    const r = join(store, "dowel", "Leg 2", "Front apron");
    const hole = Math.PI * 0.1875 ** 2;
    // Faceting loses a little area (chord error 0.002″): within 1%.
    expect((r.before.host - r.after.host) / (2 * hole * (1 + k))).toBeCloseTo(1, 1);
    expect((r.before.guest - r.after.guest) / (2 * hole * (1 + k))).toBeCloseTo(1, 1);
    const built = builtJoints(store.current()).at(-1);
    expect(built?.build.derived).toEqual([
      { kind: "dowel", diameter: 0.375, length: 2 },
      { kind: "dowel", diameter: 0.375, length: 2 },
    ]);
    expect(extensions(store.current(), r.g)).toEqual({ "L-": 0, "L+": 0 });
  });

  test("dado: through the side's width; the shelf's end goes in a third of the side deep", () => {
    const store = caseSide();
    const r = join(store, "dado", "Side", "Shelf");
    expect(r.errors).toEqual([]);
    expect(r.before.host - r.after.host).toBeCloseTo(12 * 0.75 * 0.25, 6);
    expect(r.after.guest - r.before.guest).toBeCloseTo(11 * 0.75 * 0.25, 6);
    expect(extensions(store.current(), r.g)["L-"]).toBeCloseTo(0.25, 9);
  });

  test("stopped dado: stops short of the front edge, and so does the shelf's tongue", () => {
    const store = caseSide();
    const r = join(store, "dado", "Side", "Shelf", { stopped: true, stop: 0.5 });
    expect(r.before.host - r.after.host).toBeCloseTo((12 - 0.5) * 0.75 * 0.25, 6);
    expect(r.after.guest - r.before.guest).toBeCloseTo((11 - 0.5) * 0.75 * 0.25, 6);
  });

  test("a narrower dado makes a tongue on the shelf", () => {
    const store = caseSide();
    const r = join(store, "dado", "Side", "Shelf", { width: 0.5 });
    expect(r.after.guest - r.before.guest).toBeCloseTo(11 * 0.5 * 0.25, 6);
  });

  test("groove: along the top's length under the apron", () => {
    const store = createModelStore(demoTable());
    const k = store.current().settings.fitClearance;
    const r = join(store, "groove", "Top", "Front apron");
    expect(r.errors).toEqual([]);
    expect(r.before.host - r.after.host).toBeCloseTo(22 * (0.75 + k) * (0.25 + k), 6);
    expect(r.after.guest - r.before.guest).toBeCloseTo(16.5 * 0.75 * 0.25, 6);
  });

  test("rabbet: at the side's edge, half its thickness deep", () => {
    const store = caseSide(29.25);
    const r = join(store, "rabbet", "Side", "Shelf");
    expect(r.errors).toEqual([]);
    expect(r.before.host - r.after.host).toBeCloseTo(12 * 0.75 * 0.375, 6);
    expect(r.after.guest - r.before.guest).toBeCloseTo(11 * 0.75 * 0.375, 6);
  });
});
