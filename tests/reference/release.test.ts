/**
 * v1 exit criteria: all six reference projects as golden tests, cutting diagrams included
 * [OUT-10, NFR-51]. With no stock on hand everything is on the extra-stock list; with that
 * stock added ("Add what's needed") every piece is placed, inside its board or sheet, with
 * nothing overlapping and nothing left over. Cross-grain warnings are counted too [GRAIN-02].
 */

import { describe, expect, test } from "bun:test";
import { grainWarnings } from "../../src/app/grainProblems.ts";
import type { Model } from "../../src/model/types.ts";
import {
  type CuttingResult,
  cuttingDiagrams,
  cuttingSvg,
  withNeededStock,
} from "../../src/outputs/cutting.ts";
import { open } from "./golden.ts";

const shortLines = (r: CuttingResult) =>
  r.short.map(
    (s) =>
      `${s.group}: ${s.pieces.reduce((n, p) => n + p.qty, 0)} pcs, buy ${s.buy.count} × ${s.buy.length}${s.buy.widthGiven ? ` × ${s.buy.width}` : ""}`,
  );
const layoutLines = (r: CuttingResult) =>
  r.layouts.map(
    (l) =>
      `${l.group} ${l.length}×${l.width.toFixed(2)}: ${l.pieces.length} pcs ${(l.yieldFraction * 100).toFixed(0)}%`,
  );

/** Every piece inside its stock, none overlapping another (kerf apart). */
function placedCleanly(r: CuttingResult) {
  for (const l of r.layouts) {
    const rects = l.pieces.map((p) => ({
      x0: p.x,
      y0: p.y,
      x1: p.x + (p.turned ? p.width : p.length),
      y1: p.y + (p.turned ? p.length : p.width),
    }));
    for (const a of rects) {
      expect(a.x0).toBeGreaterThanOrEqual(-1e-9);
      expect(a.y0).toBeGreaterThanOrEqual(-1e-9);
      expect(a.x1).toBeLessThanOrEqual(l.length + 1e-9);
      expect(a.y1).toBeLessThanOrEqual(l.width + 1e-9);
      for (const b of rects) {
        if (a === b) continue;
        const apart =
          a.x1 + r.kerf - 1e-9 <= b.x0 ||
          b.x1 + r.kerf - 1e-9 <= a.x0 ||
          a.y1 + r.kerf - 1e-9 <= b.y0 ||
          b.y1 + r.kerf - 1e-9 <= a.y0;
        expect(apart).toBe(true);
      }
    }
  }
}

interface Golden {
  file: string;
  short: string[];
  layouts: string[];
  grain: number;
}

const GOLDEN: Golden[] = [
  {
    file: "shaker-table.mnwd",
    short: [
      "Cherry 8/4: 4 pcs, buy 1 × 96 × 8",
      "Cherry 4/4: 10 pcs, buy 1 × 96 × 18.5",
      'Baltic birch plywood 1/4": 1 pcs, buy 1 × 96 × 48',
    ],
    layouts: [
      "Cherry 8/4 96×8.00: 4 pcs 32%",
      "Cherry 4/4 96×18.50: 10 pcs 64%",
      'Baltic birch plywood 1/4" 96×48.00: 1 pcs 4%',
    ],
    // The side and back aprons' six tenons, 4 1/4″ wide, glued across the aprons' grain (the
    // front has drawer rails instead).
    grain: 6,
  },
  {
    file: "dovetailed-box.mnwd",
    short: [
      "Cherry 4/4: 5 pcs, buy 1 × 96 × 8.5",
      'Baltic birch plywood 1/4": 1 pcs, buy 1 × 96 × 48',
    ],
    layouts: ["Cherry 4/4 96×8.50: 5 pcs 48%", 'Baltic birch plywood 1/4" 96×48.00: 1 pcs 2%'],
    grain: 0,
  },
  {
    file: "bookcase.mnwd",
    short: [
      'Baltic birch plywood 3/4": 6 pcs, buy 1 × 96 × 48',
      'Hardboard 1/4": 1 pcs, buy 1 × 96 × 48',
    ],
    layouts: [
      'Baltic birch plywood 3/4" 96×48.00: 6 pcs 45%',
      'Hardboard 1/4" 96×48.00: 1 pcs 20%',
    ],
    grain: 0,
  },
  {
    file: "cabinet.mnwd",
    short: [
      "Cherry 4/4: 10 pcs, buy 2 × 96 × 11.4375",
      'Baltic birch plywood 3/4": 5 pcs, buy 1 × 96 × 48',
      'Baltic birch plywood 1/4": 1 pcs, buy 1 × 96 × 48',
    ],
    layouts: [
      "Cherry 4/4 96×11.44: 6 pcs 87%",
      "Cherry 4/4 96×11.44: 4 pcs 17%",
      'Baltic birch plywood 3/4" 96×48.00: 5 pcs 44%',
      'Baltic birch plywood 1/4" 96×48.00: 1 pcs 16%',
    ],
    grain: 0,
  },
  {
    file: "bread-box.mnwd",
    short: ["Cherry 4/4: 6 pcs, buy 2 × 96 × 10.5"],
    layouts: ["Cherry 4/4 96×10.50: 5 pcs 90%", "Cherry 4/4 96×10.50: 1 pcs 14%"],
    // The solid back glued into the sides' rabbets.
    grain: 2,
  },
  {
    file: "trivet.mnwd",
    short: [
      "Cherry 4/4: 6 pcs, buy 1 × 96 × 8",
      'Baltic birch plywood 1/4": 1 pcs, buy 1 × 96 × 48',
    ],
    layouts: ["Cherry 4/4 96×8.00: 6 pcs 12%", 'Baltic birch plywood 1/4" 96×48.00: 1 pcs 1%'],
    grain: 0,
  },
];

describe("the six reference projects: cutting diagrams and movement (v1 exit criteria)", () => {
  for (const g of GOLDEN)
    test(g.file, async () => {
      const m: Model = await open(g.file);
      const none = cuttingDiagrams(m);
      expect(none.layouts).toEqual([]);
      expect(shortLines(none)).toEqual(g.short);
      const stocked = cuttingDiagrams({ ...m, stock: withNeededStock(m.stock, none) });
      expect(stocked.short).toEqual([]);
      expect(layoutLines(stocked)).toEqual(g.layouts);
      placedCleanly(stocked);
      // Every piece on the shortfall list is placed once stocked.
      const wanted = none.short.reduce((n, s) => n + s.pieces.reduce((k, p) => k + p.qty, 0), 0);
      expect(stocked.layouts.reduce((n, l) => n + l.pieces.length, 0)).toBe(wanted);
      expect(cuttingSvg(stocked, String, 4, g.file)).toContain("<svg");
      expect(grainWarnings(m).filter((w) => w.kind === "crossGlue").length).toBe(g.grain);
    });
});
