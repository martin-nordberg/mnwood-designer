import { beforeAll, describe, expect, test } from "bun:test";
import { addJoint } from "../../src/commands/jointCommands.ts";
import { createPart, setJointParam } from "../../src/commands/partCommands.ts";
import { createModelStore, type ModelStore } from "../../src/commands/store.ts";
import type { Kernel } from "../../src/geometry/kernel/interface.ts";
import { createManifoldKernel } from "../../src/geometry/kernel/manifold.ts";
import { findContact } from "../../src/joints/contact.ts";
import { builtJoints, jointContributions } from "../../src/joints/contributions.ts";
import { createEmptyModel } from "../../src/model/factory.ts";
import type { Model } from "../../src/model/types.ts";
import { GeometryService } from "../../src/worker/service.ts";

let kernel: Kernel;
beforeAll(async () => {
  kernel = await createManifoldKernel();
});

const S = Math.SQRT1_2;
const id = (m: Model, name: string) =>
  Object.values(m.instances).find((i) => i.name === name)?.id as string;

/**
 * A 1 3/4 square leg lying along X, with an apron entering its W+ face (running +Y) and another
 * its T+ face (running +Z), both 3 wide at x 2..5 and 3/4 thick, centered 7/8 in from the
 * leg's W- and T- faces: their tenons meet inside the leg.
 */
function legCorner(): ModelStore {
  const m = createEmptyModel({ units: "in" });
  m.settings.fitClearance = 0;
  const store = createModelStore(m);
  const part = (
    name: string,
    length: number,
    width: number,
    thickness: number,
    position: number[],
    rotation: number[],
  ) =>
    store.dispatch(createPart, {
      kind: "board",
      name,
      shape: { length, width, thickness },
      placement: { position, rotation, mirrored: false },
    } as never);
  part("Leg", 10, 1.75, 1.75, [0, 0, 0], [0, 0, 0, 1]);
  part("Side apron", 8, 3, 0.75, [5, 1.75, 0.5], [0, 0, S, S]);
  part("Front apron", 8, 3, 0.75, [2, 0.5, 1.75], [-0.5, -0.5, -0.5, 0.5]);
  return store;
}

function tenon(store: ModelStore, guest: string, length = 1.125) {
  const m = store.current();
  const c = findContact(m, id(m, "Leg"), id(m, guest));
  if (!c.ok) throw new Error(c.reason);
  const r = store.dispatch(addJoint, {
    type: "mortiseTenon",
    host: { inst: id(m, "Leg"), face: c.contact.hostFace },
    guest: { inst: id(m, guest), face: c.contact.guestFace },
  });
  if (!r.ok) throw new Error(r.error);
  const j = Object.values(store.current().joints).at(-1);
  if (!j) throw new Error();
  for (const [key, value] of Object.entries({ thickness: 0.25, width: 2.25, length, offset: 0 }))
    store.dispatch(setJointParam, { family: j.familyId, key, value: { value } });
}

function volumes(m: Model) {
  const svc = new GeometryService(kernel, jointContributions);
  svc.init(m);
  const part = (name: string) => svc.partOf(id(m, name))?.part;
  return {
    leg: part("Leg")?.volume ?? 0,
    side: part("Side apron")?.volume ?? 0,
    front: part("Front apron")?.volume ?? 0,
    errors: ["Leg", "Side apron", "Front apron"].flatMap((n) => part(n)?.errors ?? []),
  };
}

describe("colliding tenons are mitered [JOIN-10]", () => {
  test("two aprons into one leg: each tenon is cut back at 45°, 1/32 apart", () => {
    const store = legCorner();
    const v0 = volumes(store.current());
    tenon(store, "Side apron");
    tenon(store, "Front apron");
    const v = volumes(store.current());
    expect(v.errors).toEqual([]);
    const addSide = v.side - v0.side;
    const addFront = v.front - v0.front;
    // Each keeps the part of its tenon nearer its own face: depth ≤ the other's depth − gap/√2.
    const expected = 2.25 * 0.25 * (0.875 - 1 / 32 / Math.SQRT2);
    expect(addSide).toBeCloseTo(expected, 5);
    expect(addFront).toBeCloseTo(expected, 5);
    // The mortises don't overlap: the leg loses exactly what the tenons fill.
    expect(v0.leg - v.leg).toBeCloseTo(addSide + addFront, 5);
  });

  test("short tenons that don't meet are left alone", () => {
    const store = legCorner();
    tenon(store, "Side apron", 0.625);
    tenon(store, "Front apron", 0.625);
    for (const b of builtJoints(store.current()))
      for (const s of b.build.guest.add) expect(s.kind === "box" && s.planes?.length).toBeFalsy();
  });

  test("the apron's own contributions see the other joint (its evaluation key changes)", () => {
    const store = legCorner();
    tenon(store, "Side apron");
    const m = store.current();
    const before = JSON.stringify(jointContributions(m, id(m, "Side apron")));
    tenon(store, "Front apron");
    const m2 = store.current();
    expect(JSON.stringify(jointContributions(m2, id(m2, "Side apron")))).not.toBe(before);
  });
});

test("moving one apron marks the other for re-evaluation [JOIN-10]", async () => {
  const { affectedInstances } = await import("../../src/worker/dirty.ts");
  const { moveBy } = await import("../../src/commands/partCommands.ts");
  const store = legCorner();
  tenon(store, "Side apron");
  tenon(store, "Front apron");
  const prev = store.current();
  let patches: readonly import("immer").Patch[] = [];
  const off = store.onPatches((p: readonly import("immer").Patch[]) => {
    patches = p;
  });
  store.dispatch(moveBy, { insts: [id(prev, "Side apron")], delta: [0.25, 0, 0] });
  off?.();
  const out = affectedInstances(prev, store.current(), patches);
  expect(out === "all" || out.has(id(prev, "Front apron"))).toBe(true);
});
