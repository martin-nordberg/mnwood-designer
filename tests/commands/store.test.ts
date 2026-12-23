import { describe, expect, test } from "bun:test";
import type { Patch } from "immer";
import { applyPatches } from "immer";
import { flush } from "solid-js";
import { defineCommand } from "../../src/commands/command.ts";
import { setMeta, setSettings } from "../../src/commands/modelCommands.ts";
import { createModelStore, MIN_UNDO_DEPTH } from "../../src/commands/store.ts";
import { createEmptyModel } from "../../src/model/factory.ts";
import type { Model } from "../../src/model/types.ts";

const setOpacity = defineCommand<number>({
  id: "test.opacity",
  label: (v) => `Opacity ${v}`,
  apply(d, v) {
    if (v < 0 || v > 1) return { error: "out of range" };
    d.settings.opacity = v;
    return undefined;
  },
});

const fresh = () => createModelStore(createEmptyModel({ now: new Date(0) }));

describe("dispatch, undo and redo", () => {
  test("a command changes the model and can be undone and redone", () => {
    const s = fresh();
    const before = s.current();
    expect(s.dispatch(setMeta, { title: "Bookcase" }).ok).toBe(true);
    expect(s.current().meta.title).toBe("Bookcase");
    expect(s.current().settings).toBe(before.settings); // structural sharing
    expect(s.undo()).toBe(true);
    expect(s.current()).toEqual(before);
    expect(s.redo()).toBe(true);
    expect(s.current().meta.title).toBe("Bookcase");
  });

  test("a failing command changes nothing and records nothing", () => {
    const s = fresh();
    const r = s.dispatch(setOpacity, 2);
    expect(r).toEqual({ ok: false, error: "out of range" });
    flush();
    expect(s.canUndo()).toBe(false);
    expect(s.dispatch(setSettings, { units: "mm" } as never).ok).toBe(false);
  });

  test("a new command clears the redo stack", () => {
    const s = fresh();
    s.dispatch(setOpacity, 0.5);
    s.undo();
    s.dispatch(setOpacity, 0.25);
    expect(s.redo()).toBe(false);
  });

  test(`keeps at least ${MIN_UNDO_DEPTH} steps`, () => {
    const s = fresh();
    for (let i = 1; i <= 250; i++) s.dispatch(setMeta, { title: `T${i}` });
    let n = 0;
    while (s.undo()) n++;
    expect(n).toBe(250);
    expect(s.current().meta.title).toBe("Untitled");
  });

  test("the history lists labels and the undone count", () => {
    const s = fresh();
    s.dispatch(setMeta, { title: "A" });
    s.dispatch(setOpacity, 0.5);
    s.undo();
    flush();
    expect(s.history()).toEqual({ labels: ["Rename model", "Opacity 0.5"], undone: 1 });
    expect(s.canUndo()).toBe(true);
    expect(s.canRedo()).toBe(true);
  });
});

describe("groups", () => {
  test("several commands become one undo step", () => {
    const s = fresh();
    s.group("Set up", (d) => {
      d(setMeta, { title: "X" });
      d(setOpacity, 0.3);
      return true;
    });
    expect(s.current().meta.title).toBe("X");
    s.undo();
    expect(s.current().meta.title).toBe("Untitled");
    expect(s.current().settings.opacity).toBe(1);
  });
  test("a failure inside a group rolls back all of it", () => {
    const s = fresh();
    const r = s.group("Bad", (d) => {
      d(setMeta, { title: "X" });
      d(setOpacity, 9);
      return true;
    });
    expect(r.ok).toBe(false);
    expect(s.current().meta.title).toBe("Untitled");
    expect(s.undo()).toBe(false);
  });
});

describe("previews (drag transactions)", () => {
  test("many previews commit as one undo step with only the net change", () => {
    const s = fresh();
    s.beginPreview();
    for (const v of [0.9, 0.8, 0.7, 0.6]) s.preview(setOpacity, v);
    expect(s.current().settings.opacity).toBe(0.6);
    s.commit();
    flush();
    expect(s.history().labels).toEqual(["Opacity 0.6"]);
    s.undo();
    expect(s.current().settings.opacity).toBe(1);
  });
  test("cancel restores the model and records nothing", () => {
    const s = fresh();
    const before = s.current();
    s.beginPreview();
    s.preview(setOpacity, 0.4);
    s.cancel();
    expect(s.current()).toBe(before);
    expect(s.canUndo()).toBe(false);
  });
  test("dispatch is refused during a drag", () => {
    const s = fresh();
    s.beginPreview();
    expect(s.dispatch(setMeta, { title: "no" }).ok).toBe(false);
    s.cancel();
  });
});

describe("patch listeners and dirty state", () => {
  test("a mirror kept by patches always equals the model", () => {
    const s = fresh();
    let mirror: Model = s.current();
    s.onPatches((patches: Patch[]) => {
      mirror = applyPatches(mirror, patches);
    });
    s.dispatch(setMeta, { title: "A" });
    s.beginPreview();
    s.preview(setOpacity, 0.5);
    s.preview(setOpacity, 0.2);
    expect(mirror).toEqual(s.current());
    s.cancel();
    expect(mirror).toEqual(s.current());
    s.beginPreview();
    s.preview(setOpacity, 0.7);
    s.commit();
    s.undo();
    s.undo();
    s.redo();
    expect(mirror).toEqual(s.current());
    s.reset(createEmptyModel({ title: "New" }));
    expect(mirror).toEqual(s.current());
  });
  test("dirty follows the saved point through undo and redo", () => {
    const s = fresh();
    flush();
    expect(s.dirty()).toBe(false);
    s.dispatch(setMeta, { title: "A" });
    flush();
    expect(s.dirty()).toBe(true);
    s.markSaved();
    flush();
    expect(s.dirty()).toBe(false);
    s.undo();
    flush();
    expect(s.dirty()).toBe(true);
    s.redo();
    flush();
    expect(s.dirty()).toBe(false);
  });
});
