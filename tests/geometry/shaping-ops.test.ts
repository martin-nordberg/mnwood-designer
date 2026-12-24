import { beforeAll, describe, expect, test } from "bun:test";
import { Vector3 } from "three";
import { demoTable } from "../../src/app/demo.ts";
import { addShaping } from "../../src/commands/partCommands.ts";
import { createModelStore } from "../../src/commands/store.ts";
import { evalInputs, evaluationKey } from "../../src/geometry/evaluate.ts";
import type { Kernel } from "../../src/geometry/kernel/interface.ts";
import { createManifoldKernel } from "../../src/geometry/kernel/manifold.ts";
import { jointContributions } from "../../src/joints/contributions.ts";
import { worldMatrix } from "../../src/model/transforms.ts";
import type { Model } from "../../src/model/types.ts";
import { defaultTaper } from "../../src/tools/shape.tsx";
import { GeometryService } from "../../src/worker/service.ts";

let kernel: Kernel;
beforeAll(async () => {
  kernel = await createManifoldKernel();
});
const id = (m: Model, name: string) =>
  Object.values(m.instances).find((i) => i.name === name)?.id as string;

/** World x and y range of an instance's mesh vertices near world height z. */
function rangeAt(svc: GeometryService, m: Model, name: string, z: number) {
  const part = svc.partOf(id(m, name))?.part;
  if (!part) throw new Error("not evaluated");
  const w = worldMatrix(m, id(m, name));
  const p = part.mesh.positions;
  const v = new Vector3();
  const lo = [Infinity, Infinity];
  const hi = [-Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) {
    v.set(p[i] as number, p[i + 1] as number, p[i + 2] as number).applyMatrix4(w);
    if (Math.abs(v.z - z) > 1e-6) continue;
    lo[0] = Math.min(lo[0] as number, v.x);
    lo[1] = Math.min(lo[1] as number, v.y);
    hi[0] = Math.max(hi[0] as number, v.x);
    hi[1] = Math.max(hi[1] as number, v.y);
  }
  return {
    x: [lo[0], hi[0]].map((n) => +(n as number).toFixed(4) + 0),
    y: [lo[1], hi[1]].map((n) => +(n as number).toFixed(4) + 0),
  };
}

describe("roundover, chamfer and taper on linked and mirrored copies [SHAPE-01..03, SHAPE-14]", () => {
  test("a two-face taper on Leg 1's inside faces mirrors onto Leg 2; one evaluation serves both", () => {
    const store = createModelStore(demoTable());
    const m0 = store.current();
    const leg = id(m0, "Leg 1");
    const def = m0.instances[leg]?.defId as string;
    // Leg 1 stands with L up; T runs toward −X from x = 1.75 and W toward +Y, so its inside
    // faces are T− (x = 1.75) and W+ (y = 1.75).
    const taper = defaultTaper(m0, leg, "T-");
    expect(taper).toMatchObject({ startFrom: "L+", startOffset: 6 });
    store.dispatch(addShaping, { def, op: { ...taper, endSize: { t: 1.25 } } });
    store.dispatch(addShaping, {
      def,
      op: { ...defaultTaper(m0, leg, "W+"), endSize: { w: 1.25 } },
    });
    const m = store.current();
    expect(m.definitions[def]?.shaping).toHaveLength(1);
    expect(m.definitions[def]?.shaping[0]).toMatchObject({
      faces: ["T-", "W+"],
      endSize: { t: 1.25, w: 1.25 },
    });
    const svc = new GeometryService(kernel, jointContributions);
    svc.init(m);
    expect(svc.partOf(leg)?.part.errors).toEqual([]);
    const key = (n: string) => evaluationKey(evalInputs(m, id(m, n), jointContributions).inputs);
    expect(key("Leg 2")).toBe(key("Leg 1"));
    // At the floor the inside faces have come in by 1/2; the outside faces stay.
    expect(rangeAt(svc, m, "Leg 1", 0)).toEqual({ x: [0, 1.25], y: [0, 1.25] });
    expect(rangeAt(svc, m, "Leg 2", 0)).toEqual({ x: [18.75, 20], y: [0, 1.25] });
    expect(rangeAt(svc, m, "Leg 4", 0)).toEqual({ x: [18.75, 20], y: [14.75, 16] });
    // Above the start (6″ below the top) the leg is full size.
    expect(rangeAt(svc, m, "Leg 2", 27.25)).toEqual({ x: [18.25, 20], y: [0, 1.75] });
  });

  test("a roundover added twice to the same size joins one op; a different size is another", () => {
    const store = createModelStore(demoTable());
    const m = store.current();
    const def = m.instances[id(m, "Top")]?.defId as string;
    const op = (edge: "W+T+" | "W-T+" | "W+T-", size: number) => ({
      type: "roundover" as const,
      edges: [edge],
      params: { size: { value: size } },
      stops: { autoAtJoints: true as const, clearance: 0 },
    });
    store.dispatch(addShaping, { def, op: op("W+T+", 0.25) });
    store.dispatch(addShaping, { def, op: op("W-T+", 0.25) });
    store.dispatch(addShaping, { def, op: { ...op("W+T-", 0.125), type: "chamfer" } });
    const shaping = store.current().definitions[def]?.shaping ?? [];
    expect(shaping.map((s) => s.type)).toEqual(["roundover", "chamfer"]);
    expect(shaping[0]?.type === "roundover" && shaping[0]?.edges).toEqual(["W+T+", "W-T+"]);
    const svc = new GeometryService(kernel, jointContributions);
    svc.init(store.current());
    const part = svc.partOf(id(m, "Top"))?.part;
    expect(part?.errors).toEqual([]);
    const plain = 22 * 18 * 0.75;
    const removed = plain - (part?.volume ?? 0);
    // Two roundover edges along 22″ (both W edges run along L) and one chamfer edge.
    const r = 0.25;
    const expected = 2 * (r * r - (Math.PI * r * r) / 4) * 22 + ((0.125 * 0.125) / 2) * 22;
    expect(removed / expected).toBeCloseTo(1, 1);
  });
});
