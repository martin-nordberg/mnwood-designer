import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { demoTable } from "../../src/app/demo.ts";
import { obbOf, obbOverlap } from "../../src/collision/limits.ts";
import { addJoint } from "../../src/commands/jointCommands.ts";
import { setJointParam } from "../../src/commands/partCommands.ts";
import { stretchFace } from "../../src/commands/propagate.ts";
import { createModelStore } from "../../src/commands/store.ts";
import { autoDimensions } from "../../src/dims/auto.ts";
import { findContact } from "../../src/joints/contact.ts";
import { jointState } from "../../src/joints/state.ts";
import { formatForSettings } from "../../src/model/format.ts";
import { bodySize, worldBox } from "../../src/model/transforms.ts";
import type { Model } from "../../src/model/types.ts";
import { cutList, cutListCsv, rowLabel } from "../../src/outputs/cutlist.ts";
import { decodeFile } from "../../src/persistence/codec.ts";
import { buildBookcase, instId } from "../fixtures/bookcase.ts";

const fmt = (m: Model) => (v: number) => formatForSettings(v, m.settings);

/** Cut-list rows as text, the way a woodworker reads them. */
const rows = (m: Model) =>
  cutList(m).map(
    (r) =>
      `${r.label} | ${r.name} | ${r.qty} | ${fmt(m)(r.length)} × ${r.round ? "⌀" : ""}${fmt(m)(r.width)}${r.round ? "" : ` × ${fmt(m)(r.thickness)}`} | ${r.material} | ${r.grain}`,
  );

const BOOKCASE_GOLDEN = [
  "A | Left side, Right side | 2 | 36 × 11 1/4 × 3/4 | Baltic birch plywood | Along length",
  "B | Bottom, Shelf 1, Shelf 2, Top | 4 | 29 × 11 × 3/4 | Baltic birch plywood | Along length",
  "C | Back | 1 | 29 1/4 × 32 1/4 × 1/4 | Hardboard | ",
];

async function fixture(): Promise<Model> {
  const bytes = readFileSync(new URL("../fixtures/bookcase.mnwd", import.meta.url));
  const r = await decodeFile(new Uint8Array(bytes));
  if (!r.ok) throw new Error(`${r.message}: ${r.details.join("; ")}`);
  return r.file.model;
}

describe("the plywood bookcase (Phase 1 exit criteria)", () => {
  test("the fixture opens, and its cut list matches the golden rows [OUT-11, DUP-12]", async () => {
    expect(rows(await fixture())).toEqual(BOOKCASE_GOLDEN);
  });

  test("rebuilding it from commands gives the same cut list", () => {
    expect(rows(buildBookcase().current())).toEqual(BOOKCASE_GOLDEN);
  });

  test("no problems: every joint is valid and no parts overlap", async () => {
    const m = await fixture();
    for (const j of Object.values(m.joints)) expect(jointState(m, j).ok).toBe(true);
    const ids = Object.keys(m.instances);
    for (const a of ids)
      for (const b of ids)
        if (a < b) {
          const oa = obbOf(m, a);
          const ob = obbOf(m, b);
          if (!oa || !ob) throw new Error("no box");
          expect(obbOverlap(oa, ob, 1e-4), `${a} ${b}`).toBe(false);
        }
  });

  test("auto dimensions: 30 × 36 overall, equal 9 3/4 shelf spacing [DIM-01]", async () => {
    const m = await fixture();
    const front = autoDimensions(m, "front").map(
      (d) => `${d.kind}:${"xyz"[d.axis]}:${fmt(m)(d.value)}`,
    );
    // The back spans the whole case, so its size is the overall dimension.
    expect(front.filter((d) => /^(overall|size):x:30$/.test(d))).toHaveLength(1);
    expect(front.filter((d) => /^(overall|size):z:36$/.test(d))).toHaveLength(1);
    expect(front.filter((d) => d === "gap:z:9 3/4")).toHaveLength(3);
    expect(front).toContain("gap:x:28 1/2");
  });

  test("widening the case: the mirrored sides share the move; shelves and back stretch [PARAM-03, R-1]", () => {
    const store = buildBookcase();
    const m = store.current();
    const top = instId(m, "Top");
    expect(store.dispatch(stretchFace, { inst: top, face: "L+", value: 34.5 }).ok).toBe(true);
    const after = store.current();
    // The right side is the left's mirrored twin, so each moves out half of the 6″.
    expect(worldBox(after, instId(after, "Right side")).min.x).toBeCloseTo(32.25, 6);
    expect(worldBox(after, instId(after, "Left side")).min.x).toBeCloseTo(-3, 6);
    expect(worldBox(after, instId(after, "Shelf 1")).min.x).toBeCloseTo(-2.25, 6);
    for (const j of Object.values(after.joints)) expect(jointState(after, j).ok).toBe(true);
    for (const n of ["Bottom", "Shelf 1", "Shelf 2", "Top", "Back"]) {
      const inst = after.instances[instId(after, n)];
      const def = inst && after.definitions[inst.defId];
      expect(def && bodySize(def)[0], n).toBeCloseTo(34.5, 6);
    }
    expect(rows(after)[1]).toBe(
      "B | Bottom, Shelf 1, Shelf 2, Top | 4 | 35 × 11 × 3/4 | Baltic birch plywood | Along length",
    );
  });
});

describe("cut list rules", () => {
  test("the demo table: legs fold into one row; by material, then thickest and longest", () => {
    const m = demoTable();
    expect(rows(m).map((r) => r.replace(/^\w+ \| /, ""))).toEqual([
      "Shelf | 1 | 16 1/2 × 12 1/2 × 3/4− | Baltic birch plywood | Along length",
      "Leg | 4 | 27 1/4 × 1 3/4 × 1 3/4 | Cherry | Along length",
      "Top | 1 | 22 × 18 × 3/4 | Cherry | Along length",
      "Front apron, Back apron | 2 | 16 1/2 × 4 × 3/4 | Cherry | Along length",
    ]);
  });

  test("parts left out of the cut list are left out; labels can be set", () => {
    const store = createModelStore(demoTable());
    const m = store.current();
    const shelf = m.instances[instId(m, "Shelf")];
    if (!shelf) throw new Error("no shelf");
    const next = structuredClone(m);
    (next.instances[shelf.id] as { inCutList: boolean }).inCutList = false;
    (next.instances[instId(next, "Top")] as { label?: string }).label = "T1";
    const r = cutList(next);
    expect(r.some((x) => x.name === "Shelf")).toBe(false);
    expect(r.find((x) => x.name === "Top")?.label).toBe("T1");
  });

  test("glued-up panels list their boards, with a jointing allowance [GRAIN-05]", () => {
    const m = structuredClone(demoTable());
    const top = m.instances[instId(m, "Top")];
    const def = top && m.definitions[top.defId];
    if (!def) throw new Error("no top");
    def.gluedUp = { boards: 3 };
    const r = cutList(m);
    const i = r.findIndex((x) => x.name === "Top");
    expect(r[i + 1]).toMatchObject({ kind: "board", qty: 3, name: "Top board" });
    expect(r[i + 1]?.width).toBeCloseTo(18 / 3 + 0.25, 6);
  });

  test("dowels from joints become their own rows [JOIN-13]", () => {
    const store = createModelStore(demoTable());
    const m = store.current();
    expect(
      store.dispatch(addJoint, {
        type: "dowel",
        host: { inst: instId(m, "Leg 1"), face: "T-" },
        guest: { inst: instId(m, "Front apron"), face: "L-" },
      }).ok,
    ).toBe(true);
    const dowels = cutList(store.current()).filter((x) => x.kind === "derived");
    expect(dowels).toHaveLength(1);
    expect(dowels[0]).toMatchObject({ name: "Dowel", round: true });
    expect(dowels[0]?.qty).toBeGreaterThan(0);
  });

  test("wedges from a wedged through tenon are listed in the apron's wood [JOIN-13]", () => {
    const store = createModelStore(demoTable());
    const m = store.current();
    const r = store.dispatch(addJoint, {
      type: "throughMortiseTenon",
      host: { inst: instId(m, "Leg 1"), face: "T-" },
      guest: { inst: instId(m, "Front apron"), face: "L-" },
    });
    expect(r.ok).toBe(true);
    const joint = Object.values(store.current().joints)[0];
    if (!joint) throw new Error("no joint");
    store.dispatch(setJointParam, {
      family: joint.familyId,
      key: "wedges",
      value: { value: true },
    });
    const wedges = cutList(store.current()).filter((x) => x.name === "Wedge");
    expect(wedges).toHaveLength(1);
    expect(wedges[0]).toMatchObject({ qty: 2, material: "Cherry", round: false });
  });

  test("loose tenons are listed as tenon stock [JOIN-13]", () => {
    const store = createModelStore(demoTable());
    const m = store.current();
    for (const leg of ["Leg 1", "Leg 2"]) {
      const c = findContact(m, instId(m, leg), instId(m, "Front apron"));
      if (!c.ok) throw new Error(c.reason);
      expect(
        store.dispatch(addJoint, {
          type: "looseTenon",
          host: { inst: instId(m, leg), face: c.contact.hostFace },
          guest: { inst: instId(m, "Front apron"), face: c.contact.guestFace },
        }).ok,
      ).toBe(true);
    }
    const rows = cutList(store.current()).filter((x) => x.name === "Loose tenon");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ qty: 4, material: "Tenon stock" });
  });

  test("CSV: BOM, header, quoting per RFC 4180, decimal columns", () => {
    const m = demoTable();
    const rowsIn = cutList(m);
    const first = rowsIn[0];
    if (!first) throw new Error("empty");
    first.notes = 'Pick "straight" stock, no knots';
    const csv = cutListCsv(rowsIn, fmt(m));
    expect(
      csv.startsWith("\uFEFFLabel,Name,Qty,Length,Width,Thickness,Material,Grain,Notes,"),
    ).toBe(true);
    const line = csv.split("\r\n")[1];
    expect(line).toBe(
      'A,Shelf,1,16 1/2,12 1/2,3/4−,Baltic birch plywood,Along length,"Pick ""straight"" stock, no knots",16.5,12.5,0.7188',
    );
    expect(csv.endsWith("\r\n")).toBe(true);
  });

  test("labels run A … Z, AA, AB", () => {
    expect([0, 25, 26, 27, 51, 52].map(rowLabel)).toEqual(["A", "Z", "AA", "AB", "AZ", "BA"]);
  });
});

describe("overall sizes include what joints add [§5.4, OUT-11]", () => {
  test("a panel in grooves on all four edges is listed with its tongues, both ways", async () => {
    const { buildDovetailBox } = await import("../fixtures/dovetailBox.ts");
    const m = buildDovetailBox().current();
    const bottom = cutList(m).find((r) => r.name === "Bottom");
    // 11 × 7 between the sides, plus a 1/8 tongue on each edge.
    expect(
      bottom && [fmt(m)(bottom.length), fmt(m)(bottom.width), fmt(m)(bottom.thickness)],
    ).toEqual(["11 1/4", "7 1/4", "1/4"]);
  });
});
