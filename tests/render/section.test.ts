import { describe, expect, test } from "bun:test";
import { Vector3 } from "three";
import { createEmptyModel } from "../../src/model/factory.ts";
import type { SectionPlane } from "../../src/model/types.ts";
import {
  axisOf,
  axisSection,
  cuts,
  flipSection,
  isCutAway,
  KEEP_ALL,
  keptPlane,
  planeBasis,
  removedPlane,
  sectionLabel,
  sideOf,
} from "../../src/render/section.ts";

// Section-plane math [VIEW-09] (design §10.8).

const cut: SectionPlane = { normal: [0, 0, 1], point: [0, 0, 10], on: true, ghost: false };

describe("section planes", () => {
  test("the arrow's side is cut away; three.js keeps the other", () => {
    expect(sideOf(cut, { x: 5, y: 5, z: 12 })).toBe(2);
    expect(isCutAway(cut, "a", { x: 0, y: 0, z: 11 })).toBe(true);
    expect(isCutAway(cut, "a", { x: 0, y: 0, z: 9 })).toBe(false);
    const kept = keptPlane(cut);
    expect(kept.distanceToPoint(new Vector3(0, 0, 9))).toBeGreaterThan(0);
    expect(kept.distanceToPoint(new Vector3(0, 0, 11))).toBeLessThan(0);
    const removed = removedPlane(cut);
    expect(removed.distanceToPoint(new Vector3(0, 0, 11))).toBeGreaterThan(0);
    expect(KEEP_ALL.distanceToPoint(new Vector3(1e5, -1e5, -1e5))).toBeGreaterThan(0);
  });

  test("off, or a part outside the scope, cuts nothing", () => {
    expect(isCutAway({ ...cut, on: false }, "a", { x: 0, y: 0, z: 11 })).toBe(false);
    const scoped = { ...cut, scope: ["b"] };
    expect(isCutAway(scoped, "a", { x: 0, y: 0, z: 11 })).toBe(false);
    expect(isCutAway(scoped, "b", { x: 0, y: 0, z: 11 })).toBe(true);
    expect(cuts(scoped, "a")).toBe(false);
    expect(cuts(cut, "a")).toBe(true);
  });

  test("a cut along an axis points toward the viewer", () => {
    // Looking down from above (into −Z): the top half is cut away.
    expect(axisSection(2, [1, 2, 3], [0, 0, -1]).normal).toEqual([0, 0, 1]);
    // The front view looks along +Y: the near (−Y) half goes.
    expect(axisSection(1, [1, 2, 3], [0, 1, 0]).normal).toEqual([0, -1, 0]);
    // Seen edge-on: +axis.
    expect(axisSection(0, [1, 2, 3], [0, 1, 0]).normal).toEqual([1, 0, 0]);
    expect(axisSection(0, [1, 2, 3], [0, 1, 0]).point).toEqual([1, 2, 3]);
  });

  test("flipping keeps the plane and turns the arrow", () => {
    const f = flipSection(cut);
    expect(f.normal).toEqual([0, 0, -1]);
    expect(f.point).toEqual(cut.point);
    expect(isCutAway(f, "a", { x: 0, y: 0, z: 9 })).toBe(true);
  });

  test("the plane's basis is orthonormal and right-handed", () => {
    for (const n of [
      [0, 0, 1],
      [1, 0, 0],
      [0.6, 0.8, 0],
    ] as [number, number, number][]) {
      const { u, v } = planeBasis(n);
      expect(u.length()).toBeCloseTo(1);
      expect(v.length()).toBeCloseTo(1);
      expect(u.dot(v)).toBeCloseTo(0);
      const w = new Vector3().crossVectors(u, v);
      expect(w.x).toBeCloseTo(n[0]);
      expect(w.y).toBeCloseTo(n[1]);
      expect(w.z).toBeCloseTo(n[2]);
    }
    expect(axisOf([0, -1, 0])).toBe(1);
    expect(axisOf([0.6, 0.8, 0])).toBeUndefined();
  });

  test("the badge describes the plane", () => {
    const m = createEmptyModel();
    const fmt = (v: number) => `${v}"`;
    expect(sectionLabel(m, cut, fmt)).toBe('Z = 10"');
    expect(sectionLabel(m, { ...cut, on: false }, fmt)).toBe('Z = 10" (off)');
    expect(sectionLabel(m, { ...cut, normal: [0.6, 0.8, 0] }, fmt)).toBe("fixed");
  });
});
