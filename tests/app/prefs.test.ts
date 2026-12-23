import { describe, expect, test } from "bun:test";
import { flush } from "solid-js";
import { createPrefsStore, DEFAULT_PREFS, mergePrefs } from "../../src/app/prefs.ts";

describe("preferences", () => {
  test("missing or partial saved prefs are completed from the defaults", () => {
    expect(mergePrefs(undefined)).toEqual(DEFAULT_PREFS);
    const p = mergePrefs({ layout: { left: 300 }, newModelUnits: "mm" });
    expect(p.layout.left).toBe(300);
    expect(p.layout.right).toBe(DEFAULT_PREFS.layout.right);
    expect(p.newModelUnits).toBe("mm");
    expect(p.jitter).toEqual({ pen: 4, mouse: 2 });
  });
  test("updates are immutable snapshots", () => {
    const s = createPrefsStore(mergePrefs(undefined), false);
    const before = s.current();
    s.update((p) => {
      p.layout.left = 400;
    });
    flush();
    expect(s.prefs().layout.left).toBe(400);
    expect(before.layout.left).toBe(DEFAULT_PREFS.layout.left);
  });
});
