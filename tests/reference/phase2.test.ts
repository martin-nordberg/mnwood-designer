/**
 * Phase 2 exit criteria (implementation plan §4): the Shaker end table and the dovetailed box
 * as golden fixtures. Each opens from its file and rebuilds from commands to the same cut list,
 * has no problems, evaluates without geometry errors, has a rough list and board feet that match
 * the hand calculation, and gets default drawing sheets at a true scale.
 */

import { beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { obbOf, obbOverlap } from "../../src/collision/limits.ts";
import type { ModelStore } from "../../src/commands/store.ts";
import type { Kernel } from "../../src/geometry/kernel/interface.ts";
import { createManifoldKernel } from "../../src/geometry/kernel/manifold.ts";
import { jointContributions } from "../../src/joints/contributions.ts";
import { jointState } from "../../src/joints/state.ts";
import { formatForSettings } from "../../src/model/format.ts";
import type { Model } from "../../src/model/types.ts";
import { cutList } from "../../src/outputs/cutlist.ts";
import { roughList } from "../../src/outputs/roughlist.ts";
import {
  defaultSheets,
  STANDARD_SCALES,
  sheetRegions,
  viewExtent,
} from "../../src/outputs/sheets/layout.ts";
import { paperSize } from "../../src/outputs/sheets/paper.ts";
import { sheetPrims } from "../../src/outputs/sheets/primitives.ts";
import { toSvg } from "../../src/outputs/svg.ts";
import { decodeFile } from "../../src/persistence/codec.ts";
import { GeometryService } from "../../src/worker/service.ts";
import { instId } from "../fixtures/build.ts";
import { buildDovetailBox } from "../fixtures/dovetailBox.ts";
import { buildShakerTable } from "../fixtures/shakerTable.ts";

let kernel: Kernel;
beforeAll(async () => {
  kernel = await createManifoldKernel();
});

const fmt = (m: Model) => (v: number) => formatForSettings(v, m.settings);
const rows = (m: Model) =>
  cutList(m).map(
    (r) =>
      `${r.label} | ${r.name} | ${r.qty} | ${fmt(m)(r.length)} × ${fmt(m)(r.width)} × ${fmt(m)(r.thickness)} | ${r.material}`,
  );

async function open(file: string): Promise<Model> {
  const bytes = readFileSync(new URL(`../fixtures/${file}`, import.meta.url));
  const r = await decodeFile(new Uint8Array(bytes));
  if (!r.ok) throw new Error(`${r.message}: ${r.details.join("; ")}`);
  return r.file.model;
}

function noProblems(m: Model) {
  for (const j of Object.values(m.joints)) expect(jointState(m, j).ok, j.type).toBe(true);
  const ids = Object.keys(m.instances);
  for (const a of ids)
    for (const b of ids)
      if (a < b) {
        const oa = obbOf(m, a);
        const ob = obbOf(m, b);
        if (!oa || !ob) throw new Error("no box");
        expect(obbOverlap(oa, ob, 1e-4), `${m.instances[a]?.name} / ${m.instances[b]?.name}`).toBe(
          false,
        );
      }
}

function evaluates(m: Model) {
  const svc = new GeometryService(kernel, jointContributions);
  svc.init(m);
  for (const id of Object.keys(m.instances)) {
    const p = svc.partOf(id)?.part;
    expect(p?.errors, m.instances[id]?.name).toEqual([]);
    expect(p?.volume ?? 0).toBeGreaterThan(0);
  }
}

/** Default sheets: the overall views at a standard scale, inside the view area, true size. */
function drawings(m: Model) {
  const sheets = defaultSheets(m);
  const overall = sheets[0];
  if (!overall) throw new Error("no sheets");
  const [ax, ay, aw, ah] = sheetRegions(overall, "in").area;
  for (const v of overall.views) {
    if (v.source !== "iso") expect(STANDARD_SCALES.in).toContain(v.scale);
    const e = viewExtent(m, v);
    const w = (e[2] - e[0]) * v.scale;
    const h = (e[3] - e[1]) * v.scale;
    expect(v.position[0] - w / 2).toBeGreaterThanOrEqual(ax - 1e-6);
    expect(v.position[1] - h / 2).toBeGreaterThanOrEqual(ay - 1e-6);
    expect(v.position[0] + w / 2).toBeLessThanOrEqual(ax + aw + 1e-6);
    expect(v.position[1] + h / 2).toBeLessThanOrEqual(ay + ah + 1e-6);
  }
  // The printed page is the paper, in inches, with a matching viewBox: true to scale.
  const size = paperSize(overall, "in");
  const svg = toSvg(
    sheetPrims(m, overall, 0, sheets.length, () => undefined),
    size,
    "in",
  );
  expect(svg).toContain(
    `width="${size[0]}in" height="${size[1]}in" viewBox="0 0 ${size[0]} ${size[1]}"`,
  );
  return sheets;
}

const TABLE_GOLDEN = [
  "A | Drawer bottom | 1 | 14 1/8 × 13 3/8 × 1/4 | Baltic birch plywood",
  "B | Leg BL, Leg BR | 2 | 26 1/4 × 1 1/2 × 1 1/2 | Cherry",
  "C | Leg FL, Leg FR | 2 | 26 1/4 × 1 1/2 × 1 1/2 | Cherry",
  "D | Top | 1 | 20 × 18 × 3/4 | Cherry",
  "E | Back apron | 1 | 17 × 5 × 3/4 | Cherry",
  "F | Lower rail, Upper rail | 2 | 17 × 1 1/4 × 3/4 | Cherry",
  "G | Left apron, Right apron | 2 | 15 × 5 × 3/4 | Cherry",
  "H | Drawer front | 1 | 14 7/8 × 3 3/8 × 3/4 | Cherry",
  "I | Drawer back | 1 | 14 7/8 × 3 3/8 × 1/2 | Cherry",
  "J | Drawer left side, Drawer right side | 2 | 14 × 3 3/8 × 1/2 | Cherry",
];

const BOX_GOLDEN = [
  "A | Bottom | 1 | 11 1/4 × 7 1/4 × 1/4 | Baltic birch plywood",
  "B | Lid | 1 | 12 × 8 × 1/2 | Cherry",
  "C | Front, Back | 2 | 12 × 4 × 1/2 | Cherry",
  "D | Left end, Right end | 2 | 8 × 4 × 1/2 | Cherry",
];

describe("the Shaker end table (Phase 2 exit criteria)", () => {
  let built: ModelStore;
  beforeAll(() => {
    built = buildShakerTable();
  });

  test("the fixture opens, and rebuilding it gives the same golden cut list [OUT-11]", async () => {
    expect(rows(await open("shaker-table.mnwd"))).toEqual(TABLE_GOLDEN);
    expect(rows(built.current())).toEqual(TABLE_GOLDEN);
  });

  test("no problems; every part evaluates; the tenons meeting in the legs are mitered", async () => {
    const m = await open("shaker-table.mnwd");
    noProblems(m);
    evaluates(m);
    expect(Object.keys(m.joints)).toHaveLength(18); // 10 mortise and tenon, 4 dovetails, 4 grooves
    // The side apron's tenons and the front rails' meet inside the front legs [JOIN-T05].
    expect(JSON.stringify(jointContributions(m, instId(m, "Left apron")))).toContain('"trim"');
  });

  test("the rough list and board feet match the hand calculation [OUT-12, OUT-13]", async () => {
    const m = await open("shaker-table.mnwd");
    const r = roughList(m);
    const legs = r.rows.find((x) => x.name === "Leg FL, Leg FR");
    expect(legs).toMatchObject({ qty: 2, nominal: "8/4", length: 30.25, width: 2 });
    // By hand: legs 4 × 2 × 2 × 30 1/4; top 1 × 18 1/2 × 24; back apron 5 1/2 × 21; rails
    // 2 × 1 3/4 × 21; side aprons 2 × 5 1/2 × 19; drawer front and back 3 7/8 × 18 7/8 each;
    // drawer sides 2 × 3 7/8 × 18 (all 4/4 except the legs), over 144.
    const hand =
      (4 * 2 * 2 * 30.25 +
        18.5 * 24 +
        5.5 * 21 +
        2 * 1.75 * 21 +
        2 * 5.5 * 19 +
        2 * 3.875 * 18.875 +
        2 * 3.875 * 18) /
      144;
    expect(r.total.boardFeet).toBeCloseTo(hand, 9); // 11.19
    expect(r.total.withWaste).toBeCloseTo(hand * 1.2, 9);
    expect(r.sheets).toEqual([
      expect.objectContaining({
        material: "Baltic birch plywood",
        thickness: 0.25,
        sheets: 1,
        parts: 1,
      }),
    ]);
  });

  test("default drawing sheets: overall at a standard scale, the drawer assembly, details", async () => {
    const m = await open("shaker-table.mnwd");
    const sheets = drawings(m);
    const details = sheets.filter((s) => s.id.startsWith("detail-"));
    // One detail block per definition (design §13.4): nine, since the four legs share one.
    expect(details.flatMap((s) => s.views)).toHaveLength(9 * 3);
  });
});

describe("the dovetailed box (Phase 2 exit criteria)", () => {
  test("the fixture opens, and rebuilding it gives the same golden cut list [OUT-11]", async () => {
    expect(rows(await open("dovetailed-box.mnwd"))).toEqual(BOX_GOLDEN);
    expect(rows(buildDovetailBox().current())).toEqual(BOX_GOLDEN);
  });

  test("no problems; every part evaluates", async () => {
    const m = await open("dovetailed-box.mnwd");
    noProblems(m);
    evaluates(m);
    expect(
      Object.values(m.joints)
        .map((j) => j.type)
        .sort(),
    ).toEqual([
      "groove",
      "groove",
      "groove",
      "groove",
      "throughDovetail",
      "throughDovetail",
      "throughDovetail",
      "throughDovetail",
    ]);
  });

  test("the rough list and board feet match the hand calculation [OUT-12, OUT-13]", async () => {
    const m = await open("dovetailed-box.mnwd");
    const r = roughList(m);
    // By hand, all 4/4: lid 8 1/2 × 16; front and back 2 × 4 1/2 × 16; ends 2 × 4 1/2 × 12.
    const hand = (8.5 * 16 + 2 * 4.5 * 16 + 2 * 4.5 * 12) / 144;
    expect(r.total.boardFeet).toBeCloseTo(hand, 9); // 2.69
    expect(r.rows.every((x) => x.nominal === "4/4")).toBe(true);
    expect(r.sheets[0]?.area).toBeCloseTo((11.25 * 7.25) / 144, 9);
  });

  test("default drawing sheets at a standard scale", async () => {
    drawings(await open("dovetailed-box.mnwd"));
  });
});
