import { beforeAll, describe, expect, test } from "bun:test";
import { addJoint } from "../../src/commands/jointCommands.ts";
import { createPart, setJointParam } from "../../src/commands/partCommands.ts";
import { createModelStore, type ModelStore } from "../../src/commands/store.ts";
import type { Kernel } from "../../src/geometry/kernel/interface.ts";
import { createManifoldKernel } from "../../src/geometry/kernel/manifold.ts";
import {
  builtJoints,
  derivedItems,
  extensions,
  jointContributions,
} from "../../src/joints/contributions.ts";
import { jointContact } from "../../src/joints/overlap.ts";
import { jointState } from "../../src/joints/state.ts";
import { createEmptyModel } from "../../src/model/factory.ts";
import type { JointTypeId, Model, Quat, Vec3 } from "../../src/model/types.ts";
import { GeometryService } from "../../src/worker/service.ts";

let kernel: Kernel;
beforeAll(async () => {
  kernel = await createManifoldKernel();
});

const S = Math.SQRT1_2;
const FLAT: Quat = [0, 0, 0, 1];
const ALONG_Y: Quat = [0, 0, S, S]; // L along +y, W along −x
const id = (m: Model, name: string) =>
  Object.values(m.instances).find((i) => i.name === name)?.id as string;

type Board = { name: string; L: number; W: number; T?: number; at: Vec3; rot?: Quat };
function model(...boards: Board[]): ModelStore {
  const m = createEmptyModel({ units: "in" });
  m.settings.fitClearance = 0;
  m.settings.defaultMaterial = { kind: "species", id: "cherry" };
  const store = createModelStore(m);
  for (const b of boards)
    store.dispatch(createPart, {
      kind: "board",
      name: b.name,
      shape: { length: b.L, width: b.W, thickness: b.T ?? 0.75 },
      placement: { position: b.at, rotation: b.rot ?? FLAT, mirrored: false },
    } as never);
  return store;
}

function join(
  store: ModelStore,
  type: JointTypeId,
  params: Record<string, number | boolean> = {},
  names: [string, string] = ["Host", "Guest"],
) {
  const m0 = store.current();
  const h = id(m0, names[0]);
  const g = id(m0, names[1]);
  const svc = new GeometryService(kernel, jointContributions);
  svc.init(m0);
  const vol = (x: string) => svc.partOf(x)?.part.volume ?? 0;
  const before = { host: vol(h), guest: vol(g) };
  const c = jointContact(type, m0, h, g);
  if (!c.ok) return { contactError: c.reason } as const;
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
    hostChange: vol(h) - before.host,
    guestChange: vol(g) - before.guest,
    state: jointState(m, joint),
    built: builtJoints(m).at(-1),
    model: m,
    h,
    g,
    errors,
  };
}

/** A box corner (as for dovetails): the front along X, the side running back from its end. */
const boxCorner = () =>
  model(
    { name: "Host", L: 12, W: 4, at: [0, 0.75, 0], rot: [S, 0, 0, S] },
    { name: "Guest", L: 9.25, W: 4, at: [0, 0.75, 0], rot: [0.5, 0.5, 0.5, 0.5] },
  );
/** Flat boards: the host along X, 2 wide; the guest along Y with its edge at x = `x0`. */
const flat = (x0: number, y0: number, L = 10) =>
  model(
    { name: "Host", L: 10, W: 2, at: [0, 0, 0] },
    { name: "Guest", L, W: 2, at: [x0 + 2, y0, 0], rot: ALONG_Y },
  );

describe("miter at any angle [JOIN-T12]", () => {
  test("a square corner modeled as a butt: the guest gains the triangle the host loses", () => {
    const r = join(boxCorner(), "miter");
    if ("contactError" in r) throw new Error(r.contactError);
    expect(r.state.ok).toBe(true);
    expect(r.errors).toEqual([]);
    expect(r.hostChange).toBeCloseTo(-(0.75 * 0.75 * 4) / 2, 5);
    expect(r.guestChange).toBeCloseTo((0.75 * 0.75 * 4) / 2, 5);
    const e = extensions(r.model, r.g);
    expect(e["L-"] + e["L+"]).toBeCloseTo(0.75, 9);
  });

  test("a square corner modeled with both at long-point length: each loses half the overlap", () => {
    const r = join(flat(0, 0), "miter");
    if ("contactError" in r) throw new Error(r.contactError);
    expect(r.errors).toEqual([]);
    expect(r.hostChange).toBeCloseTo(-1.5, 5);
    expect(r.guestChange).toBeCloseTo(-1.5, 5);
  });

  test("60° (a hexagon's corner): the miter halves the angle; both parts lose the same", () => {
    const c = Math.sqrt(3) / 2;
    // Outer corner at the origin; the guest heads off at 120°, its outer edge through the origin.
    const store = model(
      { name: "Host", L: 10, W: 2, at: [0, 0, 0] },
      { name: "Guest", L: 10, W: 2, at: [2 * c, 1, 0], rot: [0, 0, c, 0.5] },
    );
    const r = join(store, "miter");
    if ("contactError" in r) throw new Error(r.contactError);
    expect(r.errors).toEqual([]);
    const triangle = ((2 / Math.sqrt(3)) * 2) / 2; // 1.155 × 2 ÷ 2
    expect(r.hostChange).toBeCloseTo(-triangle * 0.75, 4);
    expect(r.guestChange).toBeCloseTo(-triangle * 0.75, 4);
  });

  test("parts that are parallel or apart can't be mitered", () => {
    const apart = join(flat(4, 3), "miter");
    expect("contactError" in apart).toBe(true);
  });
});

describe("laps [JOIN-T13, JOIN-T24]", () => {
  test("cross lap: each gives up half its thickness where they cross", () => {
    const r = join(flat(4, -4), "halfLap");
    if ("contactError" in r) throw new Error(r.contactError);
    expect(r.errors).toEqual([]);
    expect(r.hostChange).toBeCloseTo(-1.5, 5);
    expect(r.guestChange).toBeCloseTo(-1.5, 5);
  });

  test("end lap at a corner; a deeper host cut leaves the guest less", () => {
    const r = join(flat(0, 0), "halfLap", { depth: 0.5 });
    if ("contactError" in r) throw new Error(r.contactError);
    expect(r.hostChange).toBeCloseTo(-2, 5);
    expect(r.guestChange).toBeCloseTo(-1, 5);
  });

  test("mitered half lap: a miter on the face, the host keeps the back", () => {
    const r = join(flat(0, 0), "miteredHalfLap");
    if ("contactError" in r) throw new Error(r.contactError);
    expect(r.state.ok).toBe(true);
    expect(r.errors).toEqual([]);
    expect(r.hostChange).toBeCloseTo(-0.75, 5);
    expect(r.guestChange).toBeCloseTo(-2.25, 5);
  });

  test("a mitered half lap needs both parts to end at the crossing", () => {
    const r = join(flat(4, -4), "miteredHalfLap");
    if ("contactError" in r) throw new Error(r.contactError);
    expect(r.state.ok).toBe(false);
  });

  test("parts that don't cross can't be lapped", () => {
    const r = join(flat(0, 2), "halfLap");
    expect("contactError" in r).toBe(true);
  });
});

describe("bridle [JOIN-T14]", () => {
  test("at a corner: a full-width tenon in a slot open at the host's end", () => {
    const r = join(flat(0, 2), "bridle", { thickness: 0.25 });
    if ("contactError" in r) throw new Error(r.contactError);
    expect(r.state.ok).toBe(true);
    expect(r.errors).toEqual([]);
    expect(r.guestChange).toBeCloseTo(0.25 * 2 * 2, 5);
    expect(r.hostChange).toBeCloseTo(-0.25 * 2 * 2, 5);
  });

  test("mid-length: a T-bridle, the guest forked around the notched host", () => {
    const r = join(flat(4, 2), "bridle", { thickness: 0.25 });
    if ("contactError" in r) throw new Error(r.contactError);
    expect(r.errors).toEqual([]);
    expect(r.guestChange).toBeCloseTo(2 * 0.25 * 2 * 2, 5);
    expect(r.hostChange).toBeCloseTo(-2 * 0.25 * 2 * 2, 5);
  });
});

describe("box joint [JOIN-T15]", () => {
  test("five fingers on 4″: the guest keeps three, through the host", () => {
    const r = join(boxCorner(), "boxJoint", { count: 5 });
    if ("contactError" in r) throw new Error(r.contactError);
    expect(r.errors).toEqual([]);
    expect(r.built?.params.width).toBeCloseTo(0.8, 9);
    expect(r.guestChange).toBeCloseTo(3 * 0.8 * 0.75 * 0.75, 5);
    expect(r.hostChange).toBeCloseTo(-3 * 0.8 * 0.75 * 0.75, 5);
  });

  test("defaults: an odd count of fingers about as wide as the stock is thick", () => {
    const r = join(boxCorner(), "boxJoint");
    if ("contactError" in r) throw new Error(r.contactError);
    expect((r.built?.params.count as number) % 2).toBe(1);
  });
});

describe("tongue and groove [JOIN-T16]", () => {
  test("edge to edge: a tongue the length of the joint, in a matching groove", () => {
    const store = model(
      { name: "Host", L: 10, W: 4, at: [0, 0, 0] },
      { name: "Guest", L: 10, W: 4, at: [0, 4, 0] },
    );
    const r = join(store, "tongueGroove", { thickness: 0.25, depth: 0.375 });
    if ("contactError" in r) throw new Error(r.contactError);
    expect(r.state.ok).toBe(true);
    expect(r.errors).toEqual([]);
    expect(r.guestChange).toBeCloseTo(0.25 * 0.375 * 10, 5);
    expect(r.hostChange).toBeCloseTo(-0.25 * 0.375 * 10, 5);
  });

  test("not on an end", () => {
    const r = join(boxCorner(), "tongueGroove");
    if ("contactError" in r) throw new Error(r.contactError);
    expect(r.state.ok).toBe(false);
  });
});

/** A shelf standing on a board: the shelf's end on the board's face, across it. */
const shelf = () =>
  model(
    { name: "Host", L: 10, W: 12, at: [0, 0, 0] },
    { name: "Guest", L: 8, W: 10, at: [5, 1, 0.75], rot: [0, -S, 0, S] },
  );

describe("sliding dovetail [JOIN-T17]", () => {
  test("a dovetail tongue in a matching slot, flaring by depth ÷ slope each side", () => {
    const r = join(shelf(), "slidingDovetail", { width: 0.5, depth: 0.375, slope: 4 });
    if ("contactError" in r) throw new Error(r.contactError);
    expect(r.state.ok).toBe(true);
    expect(r.errors).toEqual([]);
    const area = ((0.5 + (0.5 + (2 * 0.375) / 4)) / 2) * 0.375;
    expect(r.guestChange).toBeCloseTo(area * 10, 4);
    expect(r.hostChange).toBeCloseTo(-area * 12, 4);
  });

  test("tapered: narrower at the front; stopped: short of the front", () => {
    const straight = join(shelf(), "slidingDovetail", { width: 0.5, depth: 0.375 });
    const tapered = join(shelf(), "slidingDovetail", {
      width: 0.5,
      depth: 0.375,
      tapered: true,
      taper: 0.125,
    });
    const stopped = join(shelf(), "slidingDovetail", {
      width: 0.5,
      depth: 0.375,
      stopped: true,
      stop: 0.5,
    });
    for (const r of [straight, tapered, stopped]) if ("contactError" in r) throw new Error();
    const cut = (r: typeof straight) => ("contactError" in r ? 0 : -(r.hostChange ?? 0));
    expect(cut(tapered)).toBeLessThan(cut(straight) - 0.05);
    expect(cut(stopped)).toBeLessThan(cut(straight) - 0.05);
  });
});

describe("biscuits [JOIN-T18]", () => {
  test("#20 biscuits in slots in both parts, listed as loose items", () => {
    const store = model(
      { name: "Host", L: 10, W: 4, at: [0, 0, 0] },
      { name: "Guest", L: 10, W: 4, at: [0, 4, 0] },
    );
    const r = join(store, "biscuit", { size: 20, count: 2 });
    if ("contactError" in r) throw new Error(r.contactError);
    expect(r.errors).toEqual([]);
    const slot = (59 / 25.4) * (4 / 25.4) * (13 / 25.4);
    expect(r.hostChange).toBeCloseTo(-2 * slot, 4);
    expect(r.guestChange).toBeCloseTo(-2 * slot, 4);
    const items = derivedItems(r.model);
    expect(items).toHaveLength(1);
    expect(items[0]?.kind).toBe("biscuit");
    expect(items[0]?.count).toBe(2);
  });

  test("defaults: #20 in wide stock, one per 8″ or so", () => {
    const store = model(
      { name: "Host", L: 24, W: 4, at: [0, 0, 0] },
      { name: "Guest", L: 24, W: 4, at: [0, 4, 0] },
    );
    const r = join(store, "biscuit");
    if ("contactError" in r) throw new Error(r.contactError);
    expect(r.built?.params.size).toBe(20);
    expect(r.built?.params.count).toBe(3);
  });
});

describe("locking rabbet [JOIN-T20]", () => {
  test("the guest's tongue, on its inside face, in the host's dado", () => {
    const r = join(boxCorner(), "lockingRabbet", { tongue: 0.375, depth: 0.375 });
    if ("contactError" in r) throw new Error(r.contactError);
    expect(r.errors).toEqual([]);
    expect(r.guestChange).toBeCloseTo(0.375 * 0.375 * 4, 5);
    expect(r.hostChange).toBeCloseTo(-0.375 * 0.375 * 4, 5);
  });
});

/** A rail's end against a thick post: room for real tenons. */
const postAndRail = () =>
  model(
    { name: "Host", L: 20, W: 2, T: 2, at: [0, 0, 0] },
    { name: "Guest", L: 12, W: 3, T: 1, at: [8.5, 2, 0.5], rot: ALONG_Y },
  );

describe("drawbore [JOIN-T21] and tusk tenon [JOIN-T23]", () => {
  test("drawbore: a peg through the host, its hole in the tenon nearer the shoulder", () => {
    const r = join(postAndRail(), "drawbore", { drawOffset: 0.0625 });
    if ("contactError" in r) throw new Error(r.contactError);
    expect(r.state.ok).toBe(true);
    expect(r.errors).toEqual([]);
    const rods = (who: "host" | "guest") =>
      (r.built?.build[who].cut ?? []).flatMap((s) => (s.kind === "rod" ? [s] : []));
    const hostN = rods("host")[0]?.from[2] ?? 0;
    const guestN = rods("guest")[0]?.from[2] ?? 0;
    expect(hostN - guestN).toBeCloseTo(0.0625, 9);
    expect(derivedItems(r.model).map((d) => d.kind)).toEqual(["peg"]);
  });

  test("tusk tenon: through and well proud, a tapered key through it outside the host", () => {
    const r = join(postAndRail(), "tuskTenon");
    if ("contactError" in r) throw new Error(r.contactError);
    expect(r.state.ok).toBe(true);
    expect(r.errors).toEqual([]);
    const proud = r.built?.params.proud as number;
    expect(proud).toBeGreaterThan(1);
    const e = extensions(r.model, r.g);
    expect(e["L-"] + e["L+"]).toBeCloseTo(2 + proud, 9);
    expect(derivedItems(r.model).map((d) => d.kind)).toEqual(["tenonKey"]);
  });
});
