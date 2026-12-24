import { describe, expect, test } from "bun:test";
import { cubeFaces } from "../../src/render/viewCube.ts";
import { viewBasis } from "../../src/render/views.ts";

const basis = (kind: Parameters<typeof viewBasis>[0]) => {
  const b = viewBasis(kind);
  return {
    right: b.right.toArray() as [number, number, number],
    up: b.up.toArray() as [number, number, number],
    dir: b.dir.toArray() as [number, number, number],
  };
};

describe("view cube [VIEW-03]", () => {
  test("a standard view sees only its own face, head-on and square", () => {
    for (const kind of ["front", "back", "left", "right", "top", "bottom"] as const) {
      const faces = cubeFaces(basis(kind));
      expect(faces.map((f) => f.kind)).toEqual([kind]);
      const [f] = faces;
      expect(f?.facing).toBeCloseTo(1, 9);
      const xs = f?.points.map((p) => p[0]) ?? [];
      expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(2, 9);
    }
  });

  test("the iso view sees front, right and top, top drawn last; top is above front", () => {
    const faces = cubeFaces(basis("iso"));
    expect(faces.map((f) => f.kind).sort()).toEqual(["front", "right", "top"]);
    const top = faces.find((f) => f.kind === "top");
    const front = faces.find((f) => f.kind === "front");
    const right = faces.find((f) => f.kind === "right");
    expect(top?.center[1]).toBeLessThan(front?.center[1] ?? 0); // screen y runs down
    expect(right?.center[0]).toBeGreaterThan(front?.center[0] ?? 0);
  });
});
