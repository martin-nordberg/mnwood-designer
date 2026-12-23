import { describe, expect, test } from "bun:test";
import { Vector3 } from "three";
import { demoTable } from "../../src/app/demo.ts";
import { explodeOffsets } from "../../src/model/explode.ts";
import { modelBox } from "../../src/model/transforms.ts";
import type { Model } from "../../src/model/types.ts";

const byName = (m: Model, n: string) =>
  Object.values(m.instances).find((i) => i.name === n)?.id as string;

describe("exploded view [VIEW-06, R-6]", () => {
  test("off at 0; every part moves k × (its center − the model's center)", () => {
    const m = demoTable();
    expect(explodeOffsets(m, 0).size).toBe(0);
    const k = 0.5;
    const offsets = explodeOffsets(m, k);
    const all = modelBox(m, Object.keys(m.instances)).getCenter(new Vector3());
    for (const id of Object.keys(m.instances)) {
      const c = modelBox(m, [id]).getCenter(all.clone());
      const o = offsets.get(id);
      expect(o?.[0]).toBeCloseTo(k * (c.x - all.x), 9);
      expect(o?.[1]).toBeCloseTo(k * (c.y - all.y), 9);
      expect(o?.[2]).toBeCloseTo(k * (c.z - all.z), 9);
    }
    // The top goes up, the shelf down, the legs out to their corners.
    expect(offsets.get(byName(m, "Top"))?.[2]).toBeGreaterThan(0);
    expect(offsets.get(byName(m, "Shelf"))?.[2]).toBeLessThan(0);
  });

  test("level by level: parts in an assembly move with it, then apart within it", () => {
    const m = structuredClone(demoTable());
    const legs = ["Leg 1", "Leg 2", "Leg 3", "Leg 4"].map((n) => byName(m, n));
    m.assemblies.a1 = {
      id: "a1",
      name: "Base",
      children: legs.map((id) => ({ kind: "inst", id })),
    };
    m.rootItems = [
      ...m.rootItems.filter((r) => !(r.kind === "inst" && legs.includes(r.id))),
      { kind: "asm", id: "a1" },
    ];
    const k = 1;
    const offsets = explodeOffsets(m, k);
    const box = (ids: string[]) => modelBox(m, ids);
    const root = box(Object.keys(m.instances)).getCenter(new Vector3());
    const asm = box(legs).getCenter(root.clone());
    const leg = box([legs[0] as string]).getCenter(root.clone());
    const expected = asm.clone().sub(root).add(leg.clone().sub(asm));
    const o = offsets.get(legs[0] as string);
    expect(o?.[0]).toBeCloseTo(expected.x, 9);
    expect(o?.[2]).toBeCloseTo(expected.z, 9);
  });

  test("the model isn't changed", () => {
    const m = demoTable();
    const before = JSON.stringify(m);
    explodeOffsets(m, 1.5);
    expect(JSON.stringify(m)).toBe(before);
  });
});
