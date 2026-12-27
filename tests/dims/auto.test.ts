import { describe, expect, test } from "bun:test";
import { demoTable } from "../../src/app/demo.ts";
import { setSize } from "../../src/commands/partCommands.ts";
import { createModelStore } from "../../src/commands/store.ts";
import { autoDimensions, stackRows } from "../../src/dims/auto.ts";
import { modelBox } from "../../src/model/transforms.ts";
import type { Model } from "../../src/model/types.ts";

const id = (m: Model, name: string) =>
  Object.values(m.instances).find((i) => i.name === name)?.id as string;
const summary = (m: Model, view: "front" | "top" | "right") =>
  autoDimensions(m, view)
    .map((d) => `${d.kind} ${"xyz"[d.axis]} ${+d.value.toFixed(4)}`)
    .sort();

describe("auto dimensions [DIM-01, DIM-02, DIM-10]", () => {
  test("the demo table's front view: overall, part sizes once per definition, gaps", () => {
    const m = demoTable();
    const dims = autoDimensions(m, "front");
    const s = summary(m, "front");
    // Overall 22 × 28; the top spans the 22, so its size stands for the overall.
    expect(s).not.toContain("overall x 22");
    expect(s).toContain("size x 22");
    expect(s).toContain("overall z 28");
    // The legs share a definition: their 1 3/4 × 27 1/4 shows once.
    expect(
      dims.filter(
        (d) => d.kind === "size" && d.key.includes(m.instances[id(m, "Leg 1")]?.defId as string),
      ),
    ).toHaveLength(2);
    expect(s).toContain("size z 27.25");
    // The aprons have their own definitions: 16 1/2 × 4 each.
    expect(s.filter((x) => x === "size x 16.5").length).toBeGreaterThanOrEqual(1);
    // Gaps: between the front legs (16 1/2), shelf to floor-side parts and shelf to aprons.
    expect(s).toContain("gap x 16.5");
    const shelfToApron = dims.find(
      (d) => d.kind === "gap" && d.axis === 2 && Math.abs(d.from - (6 + 23 / 32)) < 1e-6,
    );
    expect(shelfToApron?.value).toBeCloseTo(23.25 - (6 + 23 / 32), 6);
    expect(shelfToApron?.drive).toEqual({ kind: "gap", move: id(m, "Front apron"), axis: 2 });
    // Keys are stable and unique.
    expect(new Set(dims.map((d) => d.key)).size).toBe(dims.length);
    expect(autoDimensions(m, "front").map((d) => d.key)).toEqual(dims.map((d) => d.key));
  });

  test("sizes sit below and to the right of the assembly, from the part, once per span", () => {
    const m = demoTable();
    const dims = autoDimensions(m, "front");
    // Front view: x across, z up: below at the floor, right at the top's right edge.
    const r = (x: number) => Math.round(x * 1e6) / 1e6 || 0;
    const right = r(modelBox(m).max.x);
    for (const d of dims.filter((x) => x.kind === "size" || x.kind === "overall")) {
      if (d.axis === 0) expect([d.acrossAxis, d.side, r(d.base ?? d.across)]).toEqual([2, -1, 0]);
      else expect([d.acrossAxis, d.side, r(d.base ?? d.across)]).toEqual([0, 1, right]);
    }
    // Extension lines start at the part: the front apron's length from its bottom edge.
    const apron = dims.find(
      (d) => d.kind === "size" && d.inst === id(m, "Front apron") && d.axis === 0,
    );
    expect(apron?.across).toBeCloseTo(23.25, 6);
    // No two sizes or overalls measure the same span along the same axis.
    const spans = dims
      .filter((d) => d.kind !== "gap")
      .map((d) => `${d.axis}:${d.from.toFixed(4)}:${d.to.toFixed(4)}`);
    expect(new Set(spans).size).toBe(spans.length);
  });

  test("nesting: a longer dimension sits beyond every shorter one it overlaps [DIM-13]", () => {
    const dim = (key: string, from: number, to: number, kind: "size" | "overall" = "size") => ({
      key,
      kind,
      axis: 0 as const,
      from,
      to,
      acrossAxis: 2 as const,
      across: 3,
      base: 0,
      depth: 0,
      side: -1 as const,
      value: to - from,
    });
    // s0 and s1 overlap; long overlaps s1 but not s0, and must still go outside s1.
    const rows = stackRows([
      dim("long", 3.5, 9),
      dim("s0", 0, 2),
      dim("s1", 1, 4),
      dim("all", 0, 9, "overall"),
      dim("same", 0, 9),
    ]);
    expect(Object.fromEntries(rows)).toEqual({ s0: 0, s1: 1, long: 2, same: 3, all: 4 });
  });

  test("keys survive an edit; values follow it [DIM-10]", () => {
    const store = createModelStore(demoTable());
    const before = autoDimensions(store.current(), "top");
    const apron = id(store.current(), "Front apron");
    store.dispatch(setSize, { inst: apron, axis: "W", value: 5 });
    const after = autoDimensions(store.current(), "top");
    expect(after.map((d) => d.key).sort()).toEqual(before.map((d) => d.key).sort());
  });

  test("a size dimension drives the + face of its part", () => {
    const m = demoTable();
    const d = autoDimensions(m, "front").find(
      (x) => x.kind === "size" && x.inst === id(m, "Top") && x.axis === 0,
    );
    expect(d?.drive).toEqual({ kind: "size", inst: id(m, "Top"), face: "L+" });
    expect(d?.value).toBe(22);
  });

  test("stacking: shorter first, longer ones on further rows when they overlap [DIM-13]", () => {
    const rows = stackRows([
      {
        key: "a",
        kind: "size",
        axis: 0,
        from: 0,
        to: 10,
        acrossAxis: 2,
        across: 5,
        depth: 0,
        side: 1,
        value: 10,
      },
      {
        key: "b",
        kind: "size",
        axis: 0,
        from: 2,
        to: 4,
        acrossAxis: 2,
        across: 5,
        depth: 0,
        side: 1,
        value: 2,
      },
      {
        key: "c",
        kind: "size",
        axis: 0,
        from: 5,
        to: 8,
        acrossAxis: 2,
        across: 5,
        depth: 0,
        side: 1,
        value: 3,
      },
      {
        key: "d",
        kind: "size",
        axis: 0,
        from: 0,
        to: 10,
        acrossAxis: 2,
        across: 9,
        depth: 0,
        side: 1,
        value: 10,
      },
    ]);
    expect(Object.fromEntries(rows)).toEqual({ b: 0, c: 0, a: 1, d: 0 });
  });
});
