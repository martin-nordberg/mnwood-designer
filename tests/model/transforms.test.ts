import { describe, expect, test } from "bun:test";
import { createSignal, flush } from "solid-js";
import { Matrix4, Quaternion, Vector3 } from "three";
import { createEmptyModel } from "../../src/model/factory.ts";
import { createSelectors } from "../../src/model/selectors.ts";
import {
  allEdges,
  edgeAxis,
  edgeEndpointsLocal,
  edgeName,
  faceTowards,
  faceWorld,
  isAxisAligned,
  matrixToAffine,
  matrixToPlacement,
  movedBase,
  placementMatrix,
  resolvedPlacement,
  worldAxisOf,
  worldBox,
} from "../../src/model/transforms.ts";
import type { Model, PartDefinition, Placement } from "../../src/model/types.ts";

const board = (id: string, l: number, w: number, t: number): PartDefinition => ({
  id,
  kind: "board",
  shape: { length: l, width: w, thickness: t },
  material: { kind: "species", id: "cherry" },
  grain: "L",
  finish: { kind: "natural" },
  shaping: [],
  notes: "",
});

const near = (a: number[], b: number[], eps = 1e-9) =>
  a.every((x, i) => Math.abs(x - (b[i] as number)) < eps);

/** A 36 × 20 table: a 1.75 × 1.75 × 28 leg at the front-left, linked into four by mirroring. */
function fourLegs(): Model {
  const m = createEmptyModel();
  m.definitions.leg = board("leg", 28, 1.75, 1.75);
  // Leg: L → world Z, W → world X, T → world Y.
  const basis = new Matrix4().makeBasis(
    new Vector3(0, 0, 1),
    new Vector3(1, 0, 0),
    new Vector3(0, 1, 0),
  );
  const base = matrixToPlacement(basis);
  m.linkGroups.g = { id: "g", defId: "leg", base, kind: "mirror" };
  const mirrorAbout = (axis: "x" | "y", c: number) => {
    const t = axis === "x" ? [c, 0, 0] : [0, c, 0];
    const s = axis === "x" ? [-1, 1, 1] : [1, -1, 1];
    return new Matrix4()
      .makeTranslation(t[0] as number, t[1] as number, 0)
      .multiply(new Matrix4().makeScale(s[0] as number, s[1] as number, 1))
      .multiply(new Matrix4().makeTranslation(-(t[0] as number), -(t[1] as number), 0));
  };
  const mx = mirrorAbout("x", 18);
  const my = mirrorAbout("y", 10);
  const ops = { fl: new Matrix4(), fr: mx, bl: my, br: mx.clone().multiply(my) };
  for (const [name, op] of Object.entries(ops)) {
    m.instances[name] = {
      id: name,
      defId: "leg",
      name,
      placement: base,
      link: { groupId: "g", op: matrixToAffine(op) },
      visible: true,
      locked: false,
      inCutList: true,
    };
    m.rootItems.push({ kind: "inst", id: name });
  }
  return m;
}

describe("placements", () => {
  test("round-trip through matrices, mirrored or not", () => {
    const cases: Placement[] = [
      { position: [1, 2, 3], rotation: [0, 0, 0, 1], mirrored: false },
      {
        position: [-4, 0, 7.5],
        rotation: new Quaternion()
          .setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 3)
          .toArray() as never,
        mirrored: true,
      },
    ];
    for (const p of cases) {
      const back = matrixToPlacement(placementMatrix(p));
      expect(back.mirrored).toBe(p.mirrored);
      expect(near(back.position, p.position)).toBe(true);
      expect(near(back.rotation, p.rotation)).toBe(true);
    }
  });
});

describe("linked mirrored legs (design §5.2)", () => {
  test("each copy sits in its corner, flush with the outside faces", () => {
    const m = fourLegs();
    const boxes = Object.fromEntries(["fl", "fr", "bl", "br"].map((id) => [id, worldBox(m, id)]));
    expect(near(boxes.fl?.min.toArray() ?? [], [0, 0, 0])).toBe(true);
    expect(near(boxes.fr?.max.toArray() ?? [], [36, 1.75, 28])).toBe(true);
    expect(near(boxes.bl?.max.toArray() ?? [], [1.75, 20, 28])).toBe(true);
    expect(near(boxes.br?.min.toArray() ?? [], [34.25, 18.25, 0])).toBe(true);
    expect(resolvedPlacement(m, m.instances.fr as never).mirrored).toBe(true);
    expect(resolvedPlacement(m, m.instances.br as never).mirrored).toBe(false); // two mirrors = a rotation
  });

  test("moving one leg 1 inch toward the center moves all four toward the center", () => {
    const m = fourLegs();
    const g = m.linkGroups.g;
    if (!g) throw new Error();
    const fr = m.instances.fr;
    if (!fr?.link) throw new Error();
    // Move the front-right leg 1" in -X (toward the center).
    g.base = movedBase(g.base, fr.link.op, [-1, 0, 0]);
    expect(worldBox(m, "fr").max.x).toBeCloseTo(35);
    expect(worldBox(m, "fl").min.x).toBeCloseTo(1);
    expect(worldBox(m, "br").max.x).toBeCloseTo(35);
    expect(worldBox(m, "bl").min.x).toBeCloseTo(1);
    expect(worldBox(m, "fl").min.y).toBeCloseTo(0); // Y unchanged
  });

  test("the inside faces of mirrored copies face the table center", () => {
    const m = fourLegs();
    // FL's W+ face points +X (toward the center); FR's W+ face points -X.
    expect(faceWorld(m, "fl", "W+").normal.toArray()).toEqual([1, 0, 0]);
    expect(faceWorld(m, "fr", "W+").normal.toArray()).toEqual([-1, 0, 0]);
    expect(faceWorld(m, "br", "T+").normal.toArray()).toEqual([0, -1, 0]);
    expect(faceTowards(m, "bl", new Vector3(0, 0, 1))).toBe("L+");
  });

  test("axis alignment and world axes", () => {
    const m = fourLegs();
    expect(isAxisAligned(m, "fr")).toBe(true);
    expect(worldAxisOf(m, "fl", "L")).toEqual({ index: 2, sign: 1 });
    expect(worldAxisOf(m, "fr", "W")).toEqual({ index: 0, sign: -1 });
  });
});

describe("faces and edges", () => {
  test("12 distinct, canonical edges", () => {
    const edges = allEdges();
    expect(new Set(edges).size).toBe(12);
    expect(edgeName("T+", "W+")).toBe("W+T+");
    expect(edgeName("W+", "W-")).toBeUndefined();
    expect(edgeAxis("W+T+")).toBe("L");
    expect(edgeAxis("L-T+")).toBe("W");
  });
  test("edge endpoints in the local frame", () => {
    const [a, b] = edgeEndpointsLocal(board("b", 30, 4, 0.75), "W+T+");
    expect(a.toArray()).toEqual([0, 4, 0.75]);
    expect(b.toArray()).toEqual([30, 4, 0.75]);
  });
});

describe("selectors", () => {
  test("only the edited instance's memo changes", () => {
    const [model, setModel] = createSignal(fourLegs());
    const sel = createSelectors(model);
    const before = ["fl", "fr", "bl", "br"].map((id) => sel.instance(id));
    const fl = model().instances.fl;
    if (!fl) throw new Error();
    const next = {
      ...model(),
      instances: { ...model().instances, fl: { ...fl, name: "Front left" } },
    };
    setModel(next);
    flush();
    const after = ["fl", "fr", "bl", "br"].map((id) => sel.instance(id));
    expect(after[0]).not.toBe(before[0]);
    expect(after.slice(1)).toEqual(before.slice(1));
    expect(after[1]).toBe(before[1]);
    expect(sel.placement("fr")?.mirrored).toBe(true);
    sel.dispose();
  });
});
