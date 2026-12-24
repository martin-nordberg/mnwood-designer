import { beforeAll, describe, expect, test } from "bun:test";
import { createPart } from "../../src/commands/partCommands.ts";
import { createModelStore } from "../../src/commands/store.ts";
import type { Kernel } from "../../src/geometry/kernel/interface.ts";
import { createManifoldKernel } from "../../src/geometry/kernel/manifold.ts";
import { jointContributions } from "../../src/joints/contributions.ts";
import { createEmptyModel } from "../../src/model/factory.ts";
import type { InstId } from "../../src/model/types.ts";
import { formatWeight, partWeight, totalWeight } from "../../src/outputs/weight.ts";
import { GeometryService } from "../../src/worker/service.ts";
import { ok } from "../fixtures/build.ts";
import { open } from "../reference/golden.ts";

let kernel: Kernel;
beforeAll(async () => {
  kernel = await createManifoldKernel();
});

describe("estimated weight [MAT-11]", () => {
  test("volume × density: a cubic meter of cherry is 560 kg; a blank stands in for missing geometry", () => {
    const store = createModelStore(createEmptyModel({ units: "mm" }));
    ok(
      store.dispatch(createPart, {
        kind: "board",
        shape: { length: 1000, width: 1000, thickness: 1000 },
        material: { kind: "species", id: "cherry" },
        placement: { position: [0, 0, 0], rotation: [0, 0, 0, 1], mirrored: false },
        ids: { def: "d", inst: "i" },
      }),
      "cube",
    );
    const m = store.current();
    expect(partWeight(m, "i" as InstId)).toBeCloseTo(560, 6);
    expect(partWeight(m, "i" as InstId, 0.5e9)).toBeCloseTo(280, 6);
    expect(totalWeight(m, () => undefined)).toEqual({ kg: 560, estimated: 1 });
  });

  test("formatted in pounds and ounces, or kilograms and grams", () => {
    expect(formatWeight(10, "in")).toBe("22 lb");
    expect(formatWeight(1, "in")).toBe("2.2 lb");
    expect(formatWeight(0.1, "in")).toBe("4 oz");
    expect(formatWeight(12.4, "mm")).toBe("12 kg");
    expect(formatWeight(3.24, "mm")).toBe("3.2 kg");
    expect(formatWeight(0.45, "mm")).toBe("450 g");
  });

  test("the Shaker end table weighs what a small cherry table does", async () => {
    const m = await open("shaker-table.mnwd");
    const svc = new GeometryService(kernel, jointContributions);
    svc.init(m);
    const t = totalWeight(m, (id) => svc.partOf(id)?.part.volume);
    expect(t.estimated).toBe(0);
    const lb = t.kg * 2.2046226;
    expect(lb).toBeGreaterThan(15);
    expect(lb).toBeLessThan(40);
  });

  test("hardware: a slide drawn as a solid box is weighed as the sheet steel it is", async () => {
    const m = await open("cabinet.mnwd");
    const hw = Object.values(m.instances).filter(
      (i) => m.definitions[i.defId]?.kind === "hardware",
    );
    expect(hw.length).toBeGreaterThan(0);
    for (const i of hw) expect(partWeight(m, i.id)).toBeLessThan(1);
  });
});
