/**
 * Phase 3 exit criteria (implementation plan §5): the cabinet with two raised-panel doors, the
 * drop-front bread box and the hexagonal trivet as golden fixtures. Each opens from its file and
 * rebuilds from commands to the same cut list and hardware list, has no invalid joints or
 * overlaps, evaluates without geometry errors, and gets default drawing sheets.
 */

import { beforeAll, describe, expect, test } from "bun:test";
import type { Kernel } from "../../src/geometry/kernel/interface.ts";
import { createManifoldKernel } from "../../src/geometry/kernel/manifold.ts";
import { jointContributions } from "../../src/joints/contributions.ts";
import type { Model } from "../../src/model/types.ts";
import { buildBreadBox } from "../fixtures/breadBox.ts";
import { instId } from "../fixtures/build.ts";
import { buildCabinet } from "../fixtures/cabinet.ts";
import { buildTrivet } from "../fixtures/trivet.ts";
import { drawings, hardwareRows, open, rows, sound } from "./golden.ts";

let kernel: Kernel;
beforeAll(async () => {
  kernel = await createManifoldKernel();
});

const types = (m: Model) =>
  Object.values(m.joints)
    .map((j) => j.type)
    .sort();
const count = (list: string[], t: string) => list.filter((x) => x === t).length;

const CABINET_GOLDEN = [
  "A | Left side, Right side | 2 | 30 × 14 × 3/4 | Baltic birch plywood",
  "B | Top | 1 | 29 1/4 × 14 × 3/4 | Baltic birch plywood",
  "C | Bottom | 1 | 29 × 14 × 3/4 | Baltic birch plywood",
  "D | Shelf | 1 | 28 3/8 × 13 × 3/4 | Baltic birch plywood",
  "E | Back | 1 | 29 × 26 × 1/4 | Baltic birch plywood",
  "F | Stile | 4 | 27 × 2 1/4 × 3/4 | Cherry",
  "G | Rail | 4 | 12 15/16 × 2 1/4 × 3/4 | Cherry",
  "H | Panel | 2 | 23 × 10 15/16 × 5/8 | Cherry",
];
const CABINET_HARDWARE = [
  "Bar pull | 2 | 3 3/4″ (96 mm) centers",
  "Concealed (Euro) hinge | 4 | Full overlay",
  "Shelf pin | 4 | 1/4″",
];

describe("the cabinet with two raised-panel doors (Phase 3 exit criteria)", () => {
  test("the fixture opens, and rebuilding it gives the same cut list and hardware [OUT-11, HW-03]", async () => {
    const m = await open("cabinet.mnwd");
    const built = buildCabinet().current();
    expect(rows(m)).toEqual(CABINET_GOLDEN);
    expect(rows(built)).toEqual(CABINET_GOLDEN);
    expect(hardwareRows(m)).toEqual(CABINET_HARDWARE);
    expect(hardwareRows(built)).toEqual(CABINET_HARDWARE);
  });

  test("no problems; two generated doors with raised panels on mortise and tenon [JOIN-T22]", async () => {
    const m = await open("cabinet.mnwd");
    sound(kernel, m);
    const t = types(m);
    expect(count(t, "mortiseTenon")).toBe(8);
    expect(count(t, "groove")).toBe(12); // 4 for the back, 4 per door panel
    expect(count(t, "dado")).toBe(2);
    expect(count(t, "rabbet")).toBe(2);
    expect(
      Object.values(m.assemblies)
        .map((a) => a.name)
        .sort(),
    ).toEqual(["Left door", "Right door"]);
    const panels = Object.values(m.definitions).filter((d) =>
      d.shaping.some((s) => s.type === "raisedPanel"),
    );
    expect(panels).toHaveLength(2);
  });

  test("default drawing sheets", async () => {
    drawings(await open("cabinet.mnwd"));
  });
});

const BREAD_GOLDEN = [
  "A | Bottom | 1 | 16 × 10 × 1/2 | Cherry",
  "B | Top | 1 | 16 × 10 × 1/2 | Cherry",
  "C | Back | 1 | 15 1/2 × 9 × 1/2 | Cherry",
  "D | Drop front | 1 | 14 7/8 × 8 3/8 × 1/2 | Cherry",
  "E | Left side, Right side | 2 | 9 × 10 × 1/2 | Cherry",
];
const BREAD_HARDWARE = ["Butt hinge | 2 | 1 1/2″ × 1 1/4″", "Knob | 1 | 1″"];

describe("the drop-front bread box (Phase 3 exit criteria)", () => {
  test("the fixture opens, and rebuilding it gives the same cut list and hardware", async () => {
    const m = await open("bread-box.mnwd");
    expect(rows(m)).toEqual(BREAD_GOLDEN);
    expect(rows(buildBreadBox().current())).toEqual(BREAD_GOLDEN);
    expect(hardwareRows(m)).toEqual(BREAD_HARDWARE);
  });

  test("no problems; the case is rabbeted; the front hangs on hinges along its bottom", async () => {
    const m = await open("bread-box.mnwd");
    sound(kernel, m);
    expect(types(m)).toEqual(Array(8).fill("rabbet"));
    const front = instId(m, "Drop front");
    // The front is free: no joints, only its hinges.
    expect(
      Object.values(m.joints).some((j) => j.host.inst === front || j.guest.inst === front),
    ).toBe(false);
  });

  test("default drawing sheets", async () => {
    drawings(await open("bread-box.mnwd"));
  });
});

const TRIVET_GOLDEN = [
  "A | Panel | 1 | 6 13/16− × 5 7/8 × 1/4 | Baltic birch plywood",
  "B | Frame side | 6 | 4 5/8− × 1 1/4 × 3/4 | Cherry",
];

describe("the hexagonal trivet (Phase 3 exit criteria)", () => {
  test("the fixture opens, and rebuilding it gives the same cut list; the tile is listed", async () => {
    const m = await open("trivet.mnwd");
    expect(rows(m)).toEqual(TRIVET_GOLDEN);
    expect(rows(buildTrivet().current())).toEqual(TRIVET_GOLDEN);
    expect(hardwareRows(m)).toEqual(["Tile | 1 | 6 3/16+ × 5 3/8 × 1/4"]);
  });

  test("no problems: a polar array of six, 60° miters, the panel in a groove, the tile glued on", async () => {
    const m = await open("trivet.mnwd");
    const svc = sound(kernel, m);
    // One member, polar-arrayed [DUP-06]: six linked copies.
    const sides = Object.values(m.instances).filter((i) => i.name.startsWith("Frame side"));
    expect(new Set(sides.map((s) => s.defId)).size).toBe(1);
    expect(Object.values(m.linkGroups ?? {}).some((g) => g.kind === "mixed")).toBe(true);
    const t = types(m);
    expect(count(t, "miter")).toBe(6);
    expect(count(t, "groove")).toBe(6);
    expect(count(t, "butt")).toBe(1);
    // Each side is a trapezoid: both ends mitered 30° off square (the saw's setting), so
    // neighbours meet at the hexagon's 120°.
    const side = sides[0];
    const cuts = side ? jointContributions(m, side.id).flatMap((c) => c.contribution.cut) : [];
    const normals = JSON.stringify(cuts).match(/"normal":\[[^\]]*\]/g) ?? [];
    const angles = normals.map((n) => {
      const [x, y] = JSON.parse(n.slice(9)) as number[];
      return Math.round((Math.atan2(Math.abs(y ?? 0), Math.abs(x ?? 0)) * 180) / Math.PI);
    });
    expect(angles).toEqual([30, 30]);
    // The panel and the tile are hexagons.
    const area = (name: string) => {
      const id = instId(m, name);
      return (svc.partOf(id)?.part?.volume ?? 0) / 0.25;
    };
    const hex = (apothem: number) => 6 * apothem * apothem * Math.tan(Math.PI / 6);
    expect(area("Panel")).toBeCloseTo(hex(4 - 1.25 + 0.25 - 0.0625), 4);
    expect(area("Tile")).toBeCloseTo(hex(4 - 1.25 - 0.0625), 4);
  });

  test("default drawing sheets", async () => {
    drawings(await open("trivet.mnwd"));
  });
});
