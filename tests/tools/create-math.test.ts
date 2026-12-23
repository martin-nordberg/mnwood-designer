import { describe, expect, test } from "bun:test";
import { Vector3 } from "three";
import { createEmptyModel } from "../../src/model/factory.ts";
import { worldBox } from "../../src/model/transforms.ts";
import type { Model } from "../../src/model/types.ts";
import { choosePlane, partFromRect, rayOnPlane, toPlane } from "../../src/tools/createMath.ts";

const FRONT = new Vector3(0, 1, 0); // looking +Y
const TOP = new Vector3(0, 0, -1);

/** The world box of a part made from a rectangle, through a real model. */
function box(
  g: NonNullable<ReturnType<typeof partFromRect>>,
  kind: "board" | "cylinder" = "board",
) {
  const m = createEmptyModel({ units: "in" }) as Model;
  m.definitions.d = {
    id: "d",
    kind,
    shape: g.shape,
    material: { kind: "species", id: "white-oak" },
    grain: "L",
    finish: { kind: "natural" },
    shaping: [],
    notes: "",
  } as never;
  m.instances.i = {
    id: "i",
    defId: "d",
    name: "x",
    placement: g.placement,
    visible: true,
    locked: false,
    inCutList: true,
  };
  const b = worldBox(m, "i");
  return [
    b.min.toArray().map((v) => Math.round(v * 1000) / 1000),
    b.max.toArray().map((v) => Math.round(v * 1000) / 1000),
  ];
}

describe("create tool geometry [SEL-05..07]", () => {
  test("standard view: the plane through the UCS origin, facing the viewer", () => {
    const p = choosePlane(FRONT, true, [0, 0, 0]);
    expect(p.n.toArray()).toEqual([0, -1, 0]);
    expect(p.source).toBe("view");
    const hit = rayOnPlane(p, new Vector3(5, -40, 3), FRONT);
    expect(hit?.toArray()).toEqual([5, 0, 3]);
  });

  test("iso: the world plane most nearly facing the screen", () => {
    const iso = new Vector3(-1, 1, -1.2).normalize();
    const p = choosePlane(iso, false, [0, 0, 0]);
    expect(p.n.toArray()).toEqual([0, 0, 1]);
    expect(p.source).toBe("nearest");
  });

  test("a face under the pointer: flush on the viewer's side", () => {
    const p = choosePlane(TOP, true, [0, 0, 0], {
      point: new Vector3(4, 4, 30),
      normal: new Vector3(0, 0, 1),
    });
    expect(p.origin.z).toBe(30);
    expect(p.n.toArray()).toEqual([0, 0, 1]);
  });

  test("a board in the Front view: longer side is L, thickness toward the viewer", () => {
    const p = choosePlane(FRONT, true, [0, 0, 0]);
    const r0 = toPlane(p, new Vector3(2, 0, 10));
    const r1 = toPlane(p, new Vector3(26, 0, 13.5));
    const g = partFromRect("board", 0.75, p, { a0: r0.a, b0: r0.b, a1: r1.a, b1: r1.b });
    expect(g?.shape).toEqual({ length: 24, width: 3.5, thickness: 0.75 });
    expect(box(g as never)).toEqual([
      [2, -0.75, 10],
      [26, 0, 13.5],
    ]);
  });

  test("a vertical drag makes a vertical board (L up)", () => {
    const p = choosePlane(FRONT, true, [0, 0, 0]);
    const g = partFromRect("board", 1.75, p, { ...toPlaneRect(p, [0, 0, 0], [1.75, 0, 28]) });
    expect(g?.shape).toEqual({ length: 28, width: 1.75, thickness: 1.75 });
    expect(box(g as never)).toEqual([
      [0, -1.75, 0],
      [1.75, 0, 28],
    ]);
  });

  test("a cylinder lies on the plane along the drag; the diameter comes from the toolbar", () => {
    const p = choosePlane(TOP, true, [0, 0, 0]);
    const g = partFromRect("cylinder", 0.5, p, { ...toPlaneRect(p, [1, 3, 0], [9, 3, 0]) });
    expect(g?.shape).toEqual({ length: 8, diameter: 0.5 });
    expect(box(g as never, "cylinder")).toEqual([
      [1, 2.75, 0],
      [9, 3.25, 0.5],
    ]);
  });

  test("a rectangle with no area makes nothing", () => {
    const p = choosePlane(FRONT, true, [0, 0, 0]);
    expect(partFromRect("board", 0.75, p, { a0: 0, b0: 0, a1: 5, b1: 0 })).toBeUndefined();
  });
});

function toPlaneRect(
  p: ReturnType<typeof choosePlane>,
  a: [number, number, number],
  b: [number, number, number],
) {
  const r0 = toPlane(p, new Vector3(...a));
  const r1 = toPlane(p, new Vector3(...b));
  return { a0: r0.a, b0: r0.b, a1: r1.a, b1: r1.b };
}
