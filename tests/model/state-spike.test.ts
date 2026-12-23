/**
 * Phase 0 evidence for ADR 0004: an immutable model updated with Immer patches keeps unchanged
 * parts by reference, so per-part Solid memos recompute only for what changed.
 */
import { describe, expect, test } from "bun:test";
import { applyPatches, enablePatches, produceWithPatches } from "immer";
import { createMemo, createRoot, createSignal, flush } from "solid-js";
import { generateBench } from "../../src/spike/bench/model.ts";

enablePatches();

describe("immutable model + Immer + Solid memos", () => {
  const model = generateBench().model;
  const apron = Object.values(model.instances).find((i) => i.name === "Front apron");
  if (!apron) throw new Error("no apron");

  test("an edit is a small patch set; unchanged parts keep their identity; undo restores", () => {
    const t0 = performance.now();
    const [next, patches, inverse] = produceWithPatches(model, (d) => {
      const inst = d.instances[apron.id];
      if (inst) inst.placement.position[2] += 0.25;
    });
    const ms = performance.now() - t0;
    console.log(
      `produceWithPatches on bench-500: ${ms.toFixed(2)} ms, ${patches.length} patch(es)`,
    );
    expect(patches.length).toBe(1);
    expect(next.instances[apron.id]).not.toBe(model.instances[apron.id]);
    let same = 0;
    for (const id of Object.keys(model.instances))
      if (next.instances[id] === model.instances[id]) same++;
    expect(same).toBe(499);
    expect(next.definitions).toBe(model.definitions);
    expect(applyPatches(next, inverse)).toEqual(model);
    expect(ms).toBeLessThan(50);
  });

  test("per-instance memos re-run only for the edited instance", () => {
    createRoot((dispose) => {
      const [current, setCurrent] = createSignal(model);
      const runs = new Map<string, number>();
      const memos = Object.keys(model.instances).map((id) =>
        createMemo(() => {
          runs.set(id, (runs.get(id) ?? 0) + 1);
          return current().instances[id];
        }),
      );
      // A consumer per memo, like the scene sync: count how often each one changes.
      let changes = 0;
      const seen = memos.map((m) => m());
      const watchers = memos.map((m, i) =>
        createMemo(() => {
          const v = m();
          if (v !== seen[i]) changes++;
          return v;
        }),
      );
      for (const w of watchers) w();

      const [next] = produceWithPatches(current(), (d) => {
        const inst = d.instances[apron.id];
        if (inst) inst.name = "Front apron (edited)";
      });
      setCurrent(next);
      flush();
      for (const w of watchers) w();
      expect(changes).toBe(1);
      dispose();
    });
  });
});
