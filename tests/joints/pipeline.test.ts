import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { demoTable } from "../../src/app/demo.ts";
import { addJoint } from "../../src/commands/jointCommands.ts";
import { moveBy } from "../../src/commands/partCommands.ts";
import { createModelStore } from "../../src/commands/store.ts";
import type { Kernel } from "../../src/geometry/kernel/interface.ts";
import { createManifoldKernel } from "../../src/geometry/kernel/manifold.ts";
import { JOINT_BUILDERS, type JointBuilder } from "../../src/joints/build.ts";
import { findContact } from "../../src/joints/contact.ts";
import { extensions, jointContributions, overallLength } from "../../src/joints/contributions.ts";
import type { Model } from "../../src/model/types.ts";
import { GeometryService } from "../../src/worker/service.ts";

let kernel: Kernel;
const saved = JOINT_BUILDERS.mortiseTenon;
beforeAll(async () => {
  kernel = await createManifoldKernel();
  // A stand-in builder: a 1/4 × 1 × 1 tenon at the contact's corner, the mortise to match.
  const fake: JointBuilder = () => ({
    host: { add: [], cut: [{ kind: "box", min: [0.25, 0.5, 0], max: [0.5, 1.5, 1] }] },
    guest: { add: [{ kind: "box", min: [0.25, 0.5, 0], max: [0.5, 1.5, 1] }], cut: [] },
    derived: [],
  });
  JOINT_BUILDERS.mortiseTenon = fake;
});
afterAll(() => {
  JOINT_BUILDERS.mortiseTenon = saved;
});

const id = (m: Model, name: string) =>
  Object.values(m.instances).find((i) => i.name === name)?.id as string;

describe("evaluation steps 2 and 5 [JOIN-04, PART-13]", () => {
  test("a guest's tenon extends its overall length; the host is cut; volumes balance", () => {
    const store = createModelStore(demoTable());
    const m0 = store.current();
    const leg = id(m0, "Leg 2");
    const apron = id(m0, "Front apron");
    const c = findContact(m0, leg, apron);
    if (!c.ok) throw new Error(c.reason);
    const svc = new GeometryService(kernel, jointContributions);
    svc.init(m0);
    svc.evaluate();
    store.onPatches((p) => svc.applyPatches(p));
    const before = {
      leg: svc.partOf(leg)?.part.volume ?? 0,
      apron: svc.partOf(apron)?.part.volume ?? 0,
    };
    store.dispatch(addJoint, {
      type: "mortiseTenon",
      host: { inst: leg, face: c.contact.hostFace },
      guest: { inst: apron, face: c.contact.guestFace },
    });
    const m = store.current();
    // The extension is on the apron's end that meets Leg 2.
    const e = extensions(m, apron);
    expect(e[c.contact.guestFace as "L-" | "L+"]).toBeCloseTo(1, 9);
    expect(overallLength(m, apron)).toBeCloseTo(16.5 + 1, 9);
    expect(svc.dirtyCount()).toBeGreaterThanOrEqual(2);
    const r = svc.evaluate();
    const after = { leg: svc.partOf(leg)?.part, apron: svc.partOf(apron)?.part };
    expect(r.results.map((x) => x.instId).sort()).toEqual([apron, leg].sort());
    expect(after.leg?.volume).toBeCloseTo(before.leg - 0.25, 6);
    expect(after.apron?.volume).toBeCloseTo(before.apron + 0.25, 6);
    expect(after.apron?.overall.L).toBeCloseTo(17.5, 9);
    // The joint's add and cut are tagged and point back at it.
    expect(after.leg?.tagTable.some((t) => t.kind === "joint" && t.role === "cut")).toBe(true);
    expect(after.apron?.tagTable.some((t) => t.kind === "joint" && t.role === "add")).toBe(true);
    const keys = r.results.find((x) => x.instId === leg)?.jointIds;
    expect(keys).toEqual(Object.keys(m.joints));
    // Moving the apron off the leg invalidates the joint: nothing is added or cut.
    store.dispatch(moveBy, { insts: [apron], delta: [-0.25, 0, 0] });
    expect(jointContributions(store.current(), leg)).toEqual([]);
  });
});
