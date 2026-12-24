import { describe, expect, test } from "bun:test";
import { grainProblem, grainWarnings } from "../../src/app/grainProblems.ts";
import { updateDefinitions } from "../../src/commands/partCommands.ts";
import { createModelStore } from "../../src/commands/store.ts";
import {
  movementCoefficient,
  seasonalMovement,
  suggestedPanelGap,
} from "../../src/model/movement.ts";
import type { DefId, Model } from "../../src/model/types.ts";
import { cutList } from "../../src/outputs/cutlist.ts";
import { open } from "../reference/golden.ts";

const settings = (m: Model, range: [number, number]) => ({ ...m.settings, humidityRange: range });

describe("wood movement [GRAIN-03]", () => {
  test("width × coefficient × the moisture swing; quartersawn moves less; sheets don't", async () => {
    const m = await open("cabinet.mnwd");
    const s = settings(m, [6, 12]);
    expect(seasonalMovement(s, { kind: "species", id: "cherry" }, 10)).toBeCloseTo(
      10 * 0.00248 * 6,
      9,
    );
    const qs = movementCoefficient({ kind: "species", id: "white-oak", quartersawn: true }) ?? 1;
    const flat = movementCoefficient({ kind: "species", id: "white-oak" }) ?? 0;
    expect(qs).toBeLessThan(flat);
    expect(seasonalMovement(s, { kind: "sheet", id: "baltic-birch" }, 10)).toBeUndefined();
  });

  test("the suggested panel gap is half the movement, rounded up to 1/32″, at least that", async () => {
    const m = await open("cabinet.mnwd");
    const s = settings(m, [6, 12]);
    // 12″ cherry: 0.179″ → 0.089″ a side → 3/32″.
    expect(suggestedPanelGap(s, { kind: "species", id: "cherry" }, 12)).toBeCloseTo(3 / 32, 9);
    expect(suggestedPanelGap(s, { kind: "species", id: "cherry" }, 1)).toBeCloseTo(1 / 32, 9);
    expect(suggestedPanelGap(s, { kind: "sheet", id: "baltic-birch" }, 12)).toBeCloseTo(1 / 32, 9);
  });
});

describe("cross-grain warnings [GRAIN-02]", () => {
  test("the Shaker table's wide apron tenons are glued across the aprons' grain", async () => {
    const m = await open("shaker-table.mnwd");
    const glue = grainWarnings(m).filter((w) => w.kind === "crossGlue");
    expect(glue.length).toBeGreaterThan(0);
    for (const w of glue) {
      if (w.kind !== "crossGlue") continue;
      expect(m.joints[w.joint]?.type).toBe("mortiseTenon");
      expect(m.instances[w.mover]?.name).toMatch(/apron/i);
      expect(w.extent).toBeGreaterThan(3);
      const p = grainProblem(m, w);
      expect(p).toMatchObject({ kind: "movement", severity: "warning" });
      expect(p.message).toMatch(/glued across its grain/);
    }
  });

  test("dovetails, dadoed shelves and plywood backs raise nothing", async () => {
    expect(grainWarnings(await open("dovetailed-box.mnwd"))).toEqual([]);
    expect(grainWarnings(await open("bookcase.mnwd"))).toEqual([]);
  });

  test("a frame's panel needs a gap of half its movement each side", async () => {
    const m = await open("cabinet.mnwd");
    expect(grainWarnings(m)).toEqual([]);
    // A wetter shop: 4–16% MC moves the cherry panels past their 1/8″ gaps.
    const wet = { ...m, settings: settings(m, [4, 16]) };
    const store = createModelStore(wet);
    const ws = grainWarnings(store.current());
    expect(ws.length).toBeGreaterThan(0);
    for (const w of ws) {
      expect(w.kind).toBe("panelGap");
      if (w.kind !== "panelGap") continue;
      expect(w.gap).toBeCloseTo(0.125, 9);
      expect(w.movement / 2).toBeGreaterThan(0.125);
      expect(grainProblem(store.current(), w).message).toMatch(/needs each side/);
    }
  });
});

describe("glued-up panels [GRAIN-05]", () => {
  test("marking a part as N boards lists them, and N must be 2 or more", async () => {
    const m = await open("cabinet.mnwd");
    const store = createModelStore(m);
    const cur = store.current();
    const inst = Object.values(cur.instances).find((i) => i.name === "Panel");
    expect(inst).toBeDefined();
    const def = inst?.defId as DefId;
    expect(
      store.dispatch(updateDefinitions, { defs: [def], changes: { gluedUp: { boards: 1 } } }).ok,
    ).toBe(false);
    expect(
      store.dispatch(updateDefinitions, { defs: [def], changes: { gluedUp: { boards: 3 } } }).ok,
    ).toBe(true);
    const boards = cutList(store.current()).filter((r) => r.kind === "board");
    expect(boards.length).toBe(1);
    expect(boards[0]?.notes).toMatch(/Glue-up board/);
  });
});
