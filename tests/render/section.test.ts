import { describe, expect, test } from "bun:test";
import { Vector3 } from "three";
import { createEmptyModel } from "../../src/model/factory.ts";
import type { Model, SectionPlane } from "../../src/model/types.ts";
import {
  atOffset,
  axisOf,
  axisSection,
  cuts,
  flipSection,
  followRef,
  isCutAway,
  KEEP_ALL,
  keptPlane,
  moveAlong,
  onFace,
  planeBasis,
  removedPlane,
  sectionLabel,
  sideOf,
  snapStops,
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

// Planes that follow a part's face (design §10.8).

/** One 10 × 4 × 2 board at `x`, its L along world X, W along Y, T along Z. */
function boardAt(x = 0): Model {
  const m = createEmptyModel();
  m.definitions.d = {
    id: "d",
    kind: "board",
    shape: { length: 10, width: 4, thickness: 2 },
    material: { kind: "species", id: "cherry" },
    grain: "L",
    finish: { kind: "natural" },
    shaping: [],
    notes: "",
  } as Model["definitions"][string];
  m.instances.a = {
    id: "a",
    defId: "d",
    name: "Apron",
    placement: { position: [x, 0, 0], rotation: [0, 0, 0, 1], mirrored: false },
    visible: true,
    locked: false,
    inCutList: true,
  };
  return m;
}

describe("planes on a face", () => {
  test("a plane on a face points out of it and cuts nothing yet", () => {
    const p = onFace(boardAt(), "a", "T+");
    expect(p?.normal).toEqual([0, 0, 1]);
    expect(p?.point).toEqual([5, 2, 2]);
    expect(p?.ref).toEqual({ instId: "a", face: "T+", offset: 0 });
    expect(onFace(boardAt(), "gone", "T+")).toBeUndefined();
  });

  test("it follows the face when the part moves, keeping offset and flip", () => {
    const m = boardAt();
    const p = onFace(m, "a", "L+");
    if (!p) throw new Error("no plane");
    const s: SectionPlane = { ...p, on: true, ghost: false };
    expect(followRef(m, s)).toBe(s);
    const deeper = atOffset(m, s, 3);
    expect(deeper.point[0]).toBeCloseTo(7);
    expect(deeper.ref?.offset).toBe(3);
    const moved = followRef(boardAt(5), flipSection(deeper));
    expect(moved.point[0]).toBeCloseTo(12);
    expect(moved.normal).toEqual([-1, 0, 0]);
    // The face is gone: it stays put, detached.
    const m2 = boardAt();
    delete m2.instances.a;
    const lost = followRef(m2, deeper);
    expect(lost.ref).toBeUndefined();
    expect(lost.detached).toBe(true);
    expect(lost.point).toEqual(deeper.point);
    expect(sectionLabel(m2, lost, String)).toBe("fixed");
  });

  test("moving along the arrow changes the offset from the face", () => {
    const m = boardAt();
    const p = onFace(m, "a", "T+");
    if (!p) throw new Error("no plane");
    const s: SectionPlane = { ...p, on: true, ghost: false };
    // Against the arrow (into the board) is deeper.
    const down = moveAlong(m, s, -0.5);
    expect(down.ref?.offset).toBeCloseTo(0.5);
    expect(down.point[2]).toBeCloseTo(1.5);
    // Flipped, the arrow points into the board: along it is deeper.
    const flipped = moveAlong(m, flipSection(s), 0.5);
    expect(flipped.ref?.offset).toBeCloseTo(0.5);
    // A plane on no face just moves.
    const free: SectionPlane = { normal: [0, 0, 1], point: [0, 0, 1], on: true, ghost: false };
    expect(moveAlong(m, free, 2).point).toEqual([0, 0, 3]);
  });

  test("a typed offset: from the face, or across an axis from the origin", () => {
    const m = boardAt();
    const axis: SectionPlane = { normal: [0, 0, -1], point: [3, 3, 9], on: true, ghost: false };
    expect(atOffset(m, axis, 1.5).point).toEqual([3, 3, 1.5]);
  });

  test("a drag snaps to parallel faces and the mid-plane between them", () => {
    const m = boardAt();
    const s: SectionPlane = { normal: [0, 0, 1], point: [0, 0, 5], on: true, ghost: false };
    const stops = snapStops(m, s, ["a"]).sort((a, b) => a - b);
    expect(stops).toEqual([-5, -4, -3]);
    // Not parallel: no stops from that pair of faces.
    expect(snapStops(m, { ...s, normal: [0.6, 0.8, 0] }, ["a"])).toEqual([]);
  });
});
