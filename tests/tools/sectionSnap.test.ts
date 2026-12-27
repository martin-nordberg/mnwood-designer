import { describe, expect, test } from "bun:test";
import { Vector3 } from "three";
import type { SectionPlane } from "../../src/model/types.ts";
import type { Candidates } from "../../src/snapping/snap.ts";
import { sectionCandidates } from "../../src/tools/sectionSnap.ts";

// Snapping with a section plane [VIEW-09] (design §10.8).

const cut: SectionPlane = { normal: [0, 0, 1], point: [0, 0, 5], on: true, ghost: false };
const c: Candidates = {
  points: [
    { kind: "vertex", point: new Vector3(0, 0, 0), inst: "a" },
    { kind: "vertex", point: new Vector3(0, 0, 10), inst: "a" },
    { kind: "origin", point: new Vector3(0, 0, 8) },
  ],
  edges: [
    { a: new Vector3(0, 0, 0), b: new Vector3(0, 0, 10), inst: "a" },
    { a: new Vector3(0, 0, 6), b: new Vector3(1, 0, 6), inst: "a" },
    { a: new Vector3(0, 0, 1), b: new Vector3(1, 0, 1), inst: "a" },
  ],
};

describe("snapping through a section", () => {
  test("no section, or one turned off, leaves the candidates alone", () => {
    expect(sectionCandidates(c, undefined, new Map())).toBe(c);
    expect(sectionCandidates(c, { ...cut, on: false }, new Map())).toBe(c);
  });

  test("points cut away go; edges crossing the plane end on it; parts' points only", () => {
    const r = sectionCandidates(c, cut, new Map());
    // The corner above the plane goes; the origin isn't part of any part, so it stays.
    expect(r.points.map((p) => p.point.z)).toEqual([0, 8]);
    expect(r.edges.length).toBe(2);
    expect(r.edges[0]?.b.z).toBeCloseTo(5);
    expect(r.edges[1]?.a.z).toBe(1);
  });

  test("the cut outlines can be snapped to", () => {
    const outline = new Float32Array([0, 0, 5, 2, 0, 5, 2, 0, 5, 2, 1, 5]);
    const r = sectionCandidates(c, cut, new Map([["a", outline]]));
    expect(r.points.filter((p) => p.point.z === 5).map((p) => p.point.x)).toEqual([0, 2]);
    expect(r.edges.length).toBe(4);
  });

  test("a part outside the section's scope keeps everything", () => {
    const r = sectionCandidates(c, { ...cut, scope: ["b"] }, new Map());
    expect(r.points.length).toBe(3);
    expect(r.edges.length).toBe(3);
  });
});
