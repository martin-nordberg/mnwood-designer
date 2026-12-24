import { beforeAll, describe, expect, test } from "bun:test";
import {
  type FrameAndPanelArgs,
  frameAndPanel,
  frameAndPanelDefaults,
} from "../../src/commands/frameAndPanel.ts";
import { createModelStore } from "../../src/commands/store.ts";
import type { Kernel } from "../../src/geometry/kernel/interface.ts";
import { createManifoldKernel } from "../../src/geometry/kernel/manifold.ts";
import { jointContributions, overallSize } from "../../src/joints/contributions.ts";
import { jointContact } from "../../src/joints/overlap.ts";
import { JOINT_TYPES } from "../../src/joints/registry.ts";
import { createEmptyModel } from "../../src/model/factory.ts";
import type { InstId, Model } from "../../src/model/types.ts";
import { GeometryService } from "../../src/worker/service.ts";

let kernel: Kernel;
beforeAll(async () => {
  kernel = await createManifoldKernel();
});

function make(over: Partial<FrameAndPanelArgs>) {
  const store = createModelStore(createEmptyModel({ units: "in" }));
  const r = store.dispatch(frameAndPanel, { ...frameAndPanelDefaults("in"), ...over });
  if (!r.ok) throw new Error(r.error);
  const m = store.current();
  const svc = new GeometryService(kernel, jointContributions);
  svc.init(m);
  const byName = (name: string) =>
    Object.values(m.instances)
      .filter((i) => i.name.startsWith(name))
      .map((i) => i.id);
  const part = (id: InstId) => svc.partOf(id)?.part;
  return { m, svc, byName, part };
}

/** Every joint valid where it is, and every part built without errors. */
function sound(m: Model, part: (id: InstId) => { errors: unknown[] } | undefined) {
  for (const j of Object.values(m.joints)) {
    const c = jointContact(j.type, m, j.host.inst, j.guest.inst, {
      host: j.host.face,
      guest: j.guest.face,
    });
    expect(c.ok ? "ok" : c.reason).toBe("ok");
    const params = m.jointFamilies[j.familyId]?.params;
    if (c.ok)
      expect(JOINT_TYPES[j.type].validPlacement(c.contact, m, params)).toEqual({ ok: true });
  }
  for (const id of Object.keys(m.instances)) expect(part(id as InstId)?.errors).toEqual([]);
}

describe("frame-and-panel generator [JOIN-T22]", () => {
  test("mortise and tenon with a raised panel: five parts in an assembly", () => {
    const { m, byName, part } = make({});
    expect(Object.keys(m.instances)).toHaveLength(5);
    expect(Object.values(m.assemblies).map((a) => [a.name, a.children.length])).toEqual([
      ["Door", 5],
    ]);
    expect(byName("Stile")).toHaveLength(2);
    expect(byName("Rail")).toHaveLength(2);
    expect(
      Object.values(m.joints)
        .map((j) => j.type)
        .sort(),
    ).toEqual([...Array(4).fill("groove"), ...Array(4).fill("mortiseTenon")]);
    // Linked: one definition each for the stiles and the rails.
    const defs = new Set(Object.values(m.instances).map((i) => i.defId));
    expect(defs.size).toBe(3);
    sound(m, part);
  });

  test("the panel is the opening plus its tongues, less the gap all round", () => {
    const { m, byName } = make({});
    const panel = byName("Panel")[0] as InstId;
    const [L, W, T] = overallSize(m, panel);
    // Opening 10.5 × 15.5; tongues 3/8 − 1/8 each side.
    expect([L, W].sort((x, y) => x - y)).toEqual([10.5 + 0.5, 15.5 + 0.5]);
    expect(T).toBeCloseTo(0.625, 9);
  });

  test("rails are the opening wide, plus their tenons", () => {
    const { m, byName } = make({});
    const rail = byName("Rail")[0] as InstId;
    const def = m.definitions[m.instances[rail]?.defId ?? ""];
    expect(def?.kind === "board" && def.shape.length).toBe(10.5);
    expect(overallSize(m, rail)[0]).toBeGreaterThan(10.5);
  });

  test("cope and stick: stub tenons the groove deep, sticking on the rails", () => {
    const { m, byName, part } = make({ corners: "copeStick" });
    sound(m, part);
    const rail = byName("Rail")[0] as InstId;
    expect(overallSize(m, rail)[0]).toBeCloseTo(10.5 + 0.75, 9);
    const def = m.definitions[m.instances[rail]?.defId ?? ""];
    expect(def?.shaping.map((s) => s.type)).toEqual(["roundover"]);
    // The stile loses the sticking and the groove right along its length.
    const stile = byName("Stile")[0] as InstId;
    const r = 0.25;
    const lost = 2.25 * 20 * 0.75 - (part(stile) as { volume: number }).volume;
    const sticking = r * r * (1 - Math.PI / 4) * 20;
    const groove = (0.25 + 0.005) * (0.375 + 0.005) * 20; // with the fit clearance
    expect(lost).toBeGreaterThan((sticking + groove) * 0.99);
    expect(lost).toBeLessThan((sticking + groove) * 1.01);
  });

  test("mitered corners with a flat plywood panel", () => {
    const { m, part } = make({ corners: "miter", panel: "flat", panelThickness: 0.25 });
    sound(m, part);
    expect(Object.values(m.joints).filter((j) => j.type === "miter")).toHaveLength(4);
  });

  test("a hexagon: six mitered sides, linked, round a hexagonal panel in their groove", () => {
    const { m, byName, part } = make({
      shape: "polygon",
      sides: 6,
      width: 8,
      stile: 1.25,
      thickness: 0.75,
      panel: "flat",
      panelThickness: 0.25,
      panelInset: 0.25,
      groove: { width: 0.25, depth: 0.25 },
      gap: 0.0625,
      plane: "XY",
    });
    sound(m, part);
    const sides = byName("Frame side");
    expect(sides).toHaveLength(6);
    expect(new Set(sides.map((id) => m.instances[id]?.defId)).size).toBe(1);
    expect(Object.values(m.joints).filter((j) => j.type === "miter")).toHaveLength(6);
    const grooves = Object.values(m.joints).filter((j) => j.type === "groove");
    expect(grooves).toHaveLength(6);
    expect(new Set(grooves.map((j) => j.familyId)).size).toBe(1);
    // The panel: a hexagon out to the groove less the gap.
    const rp = 4 - 1.25 + 0.25 - 0.0625;
    const hex = 6 * rp * rp * Math.tan(Math.PI / 6);
    const panel = byName("Panel")[0] as InstId;
    expect((part(panel) as { volume: number }).volume).toBeCloseTo(hex * 0.25, 4);
    // Each side: the trapezoid between the miters, less its groove.
    const so = 2 * 4 * Math.tan(Math.PI / 6);
    const si = 2 * 2.75 * Math.tan(Math.PI / 6);
    const trapezoid = ((so + si) / 2) * 1.25 * 0.75;
    const groove = 0.25 * 0.25 * (si + 2 * 0.125 * Math.tan(Math.PI / 6) * 2);
    const side = (part(sides[0] as InstId) as { volume: number }).volume;
    expect(side).toBeCloseTo(trapezoid - groove, 3);
  });

  test("values that make no frame are refused", () => {
    const store = createModelStore(createEmptyModel({ units: "in" }));
    const d = frameAndPanelDefaults("in");
    expect(store.dispatch(frameAndPanel, { ...d, width: 4 }).ok).toBe(false);
    expect(store.dispatch(frameAndPanel, { ...d, gap: 0.5 }).ok).toBe(false);
    expect(store.dispatch(frameAndPanel, { ...d, shape: "polygon", sides: 2 }).ok).toBe(false);
    expect(Object.keys(store.current().instances)).toHaveLength(0);
  });
});
