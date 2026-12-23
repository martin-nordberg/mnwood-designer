import { describe, expect, test } from "bun:test";
import { Box3, Quaternion, Vector3 } from "three";
import {
  basisToQuaternion,
  fitFrame,
  orbit,
  pan,
  quaternionToBasis,
  STANDARD_VIEWS,
  viewBasis,
  worldAt,
  zoomAt,
} from "../../src/render/views.ts";

const close = (a: Vector3, b: Vector3, eps = 1e-9) => a.distanceTo(b) < eps;

describe("standard view bases", () => {
  test("front looks +Y with X right and Z up", () => {
    const b = viewBasis("front");
    expect(close(b.dir, new Vector3(0, 1, 0))).toBe(true);
    expect(close(b.right, new Vector3(1, 0, 0))).toBe(true);
    expect(close(b.up, new Vector3(0, 0, 1))).toBe(true);
  });
  test("top looks down with X right and Y up", () => {
    const b = viewBasis("top");
    expect(close(b.dir, new Vector3(0, 0, -1))).toBe(true);
    expect(close(b.right, new Vector3(1, 0, 0))).toBe(true);
    expect(close(b.up, new Vector3(0, 1, 0))).toBe(true);
  });
  test("right view shows depth (+Y) to the right", () => {
    expect(close(viewBasis("right").right, new Vector3(0, 1, 0))).toBe(true);
  });
  test("every basis is orthonormal and survives a quaternion round trip", () => {
    for (const kind of [...STANDARD_VIEWS, "iso"] as const) {
      const b = viewBasis(kind);
      expect(Math.abs(b.dir.dot(b.up))).toBeLessThan(1e-12);
      expect(Math.abs(b.dir.dot(b.right))).toBeLessThan(1e-12);
      const back = quaternionToBasis(basisToQuaternion(b));
      expect(close(back.dir, b.dir, 1e-6) && close(back.up, b.up, 1e-6)).toBe(true);
    }
  });
});

describe("linked drafting frame", () => {
  const frame = { center: new Vector3(10, 20, 30), unitsPerPx: 0.1 };

  test("panning the front view changes only X and Z, so the top view keeps its X alignment", () => {
    const moved = pan(frame, viewBasis("front"), 50, -20);
    expect(moved.center.y).toBe(20);
    expect(moved.center.x).toBeCloseTo(5);
    expect(moved.center.z).toBeCloseTo(28);
  });

  test("zooming keeps the point under the pointer fixed", () => {
    const b = viewBasis("front");
    const anchor = { x: 120, y: -45 };
    const before = worldAt(frame, b, anchor);
    const zoomed = zoomAt(frame, b, 0.5, anchor);
    expect(close(worldAt(zoomed, b, anchor), before)).toBe(true);
    expect(zoomed.unitsPerPx).toBeCloseTo(0.05);
  });
});

describe("orbit", () => {
  test("keeps the pivot fixed and the distance to it", () => {
    const pivot = new Vector3(1, 2, 3);
    const frame = { center: new Vector3(5, 2, 3), unitsPerPx: 1 };
    const q = basisToQuaternion(viewBasis("front"));
    const r = orbit(frame, q, pivot, 0.4, 0.2);
    expect(r.frame.center.distanceTo(pivot)).toBeCloseTo(4);
  });
  test("pitch never flips past vertical", () => {
    const q = basisToQuaternion(viewBasis("front"));
    const r = orbit({ center: new Vector3(), unitsPerPx: 1 }, q, new Vector3(), 0, 10);
    const b = quaternionToBasis(r.q);
    expect(b.up.z).toBeGreaterThan(0);
  });
  test("yaw about Z leaves the view direction's elevation unchanged", () => {
    const q = basisToQuaternion(viewBasis("iso"));
    const before = quaternionToBasis(q).dir.z;
    const after = quaternionToBasis(
      orbit({ center: new Vector3(), unitsPerPx: 1 }, q, new Vector3(), 1.1, 0).q,
    ).dir.z;
    expect(after).toBeCloseTo(before);
    expect(q).toBeInstanceOf(Quaternion);
  });
});

describe("fitFrame", () => {
  test("fits the box with a margin and centers it", () => {
    const box = new Box3(new Vector3(0, 0, 0), new Vector3(40, 20, 30));
    const f = fitFrame(box, viewBasis("front"), 400, 300, 1);
    expect(f.unitsPerPx).toBeCloseTo(0.1); // 40 wide over 400 px; 30 high over 300 px
    expect(close(f.center, new Vector3(20, 10, 15))).toBe(true);
  });
});
