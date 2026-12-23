import { describe, expect, test } from "bun:test";
import { Vector3 } from "three";
import { demoTable } from "../../src/app/demo.ts";
import { alignAlong, partCandidates, snapOnPlane } from "../../src/snapping/snap.ts";
import { choosePlane } from "../../src/tools/createMath.ts";

// Front view at 10 px per inch: x right, z up.
const toScreen = (p: Vector3) => ({ x: p.x * 10, y: -p.z * 10 });
const plane = choosePlane(new Vector3(0, 1, 0), true, [0, 0, 0]);
const model = demoTable();
const ids = Object.keys(model.instances);
const near = (x: number, z: number) => ({
  raw: new Vector3(x, 0, z),
  pointer: toScreen(new Vector3(x, 0, z)),
});
const r = (v: Vector3) => v.toArray().map((x) => Math.round(x * 1e4) / 1e4 + 0);

describe("snapping [SEL-16, SEL-18]", () => {
  const candidates = partCandidates(model, ids);
  const base = { plane, toScreen, candidates, unitsPerPx: 0.1, step: 0.125 };

  test("a leg's corner wins over everything near it", () => {
    // Leg 1 spans x 0..1.75, z 0..27.25; its top-right corner is at (1.75, 27.25).
    const s = snapOnPlane({ ...base, ...near(1.8, 27.2) });
    expect(s.kind).toBe("vertex");
    expect(r(s.point)).toEqual([1.75, 0, 27.25]);
  });

  test("midpoints and face centers", () => {
    const s = snapOnPlane({ ...base, ...near(0.9, 13.7) });
    expect(s.kind).toBe("midpoint");
    expect(r(s.point)).toEqual([1.75, 0, 13.625]); // the nearer edge of Leg 1
  });

  test("alignment with another part's face along one axis, increments along the other", () => {
    // Level with the shelf's top (z 6 23/32) away from any point; x snaps to 1/8.
    const shelf = Object.values(model.instances).find((i) => i.name === "Shelf");
    expect(shelf).toBeDefined();
    const s = snapOnPlane({ ...base, ...near(40.1, 6.71) });
    expect(s.kind).toBe("alignment");
    expect(r(s.point)[2]).toBeCloseTo(6 + 23 / 32, 4);
    expect(r(s.point)[0]).toBe(40.125);
    expect(s.guides).toHaveLength(1);
  });

  test("far from everything: increments only", () => {
    const s = snapOnPlane({ ...base, ...near(-30.06, -10.3) });
    expect(s.kind).toBe("increment");
    expect(r(s.point)).toEqual([-30, 0, -10.25]);
  });

  test("flush alignment along an axis for moves and stretches", () => {
    // A face at x = 30 dragged left by 8.2 lands near the top's right edge (x = 21).
    const a = alignAlong(new Vector3(1, 0, 0), [new Vector3(30, 0, 5)], -8.9, candidates, 1.2);
    expect(a?.delta).toBeCloseTo(-9, 9);
    expect(
      alignAlong(new Vector3(1, 0, 0), [new Vector3(30, 0, 5)], -3, candidates, 1.2),
    ).toBeUndefined();
  });
});
