import { describe, expect, test } from "bun:test";
import { createRoot, flush } from "solid-js";
import { createActions, shortcutList, shortcutMatches } from "../../src/app/actions.ts";
import { createPrefsStore, mergePrefs } from "../../src/app/prefs.ts";
import { createSession } from "../../src/app/session.ts";
import { setMeta } from "../../src/commands/modelCommands.ts";
import { MENUS } from "../../src/ui/menubar/menus.ts";

const key = (k: string, mods: Partial<KeyboardEvent> = {}) =>
  ({
    key: k,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    ...mods,
  }) as KeyboardEvent;

describe("actions", () => {
  test("shortcut matching", () => {
    expect(shortcutMatches("Ctrl+Z", key("z", { ctrlKey: true }))).toBe(true);
    expect(shortcutMatches("Ctrl+Z", key("z", { metaKey: true }))).toBe(true);
    expect(shortcutMatches("Ctrl+Z", key("Z", { ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(shortcutMatches("Ctrl+Shift+Z", key("Z", { ctrlKey: true, shiftKey: true }))).toBe(true);
    expect(shortcutMatches("F", key("f"))).toBe(true);
    expect(shortcutMatches("F", key("f", { altKey: true }))).toBe(false);
    expect(shortcutMatches("Delete", key("Delete"))).toBe(true);
  });

  test("every menu item names a known action, and shortcuts are unique", () =>
    createRoot((dispose) => {
      const session = createSession(createPrefsStore(mergePrefs(undefined), false));
      const actions = createActions(session);
      for (const m of MENUS)
        for (const id of m.items)
          if (id !== "-" && !id.startsWith("#") && !id.startsWith("@"))
            expect(() => actions.get(id)).not.toThrow();
      const shortcuts = actions.all().flatMap((a) => (a.shortcut ? [a.shortcut] : []));
      expect(new Set(shortcuts).size).toBe(shortcuts.length);
      dispose();
    }));

  test("undo is disabled until there is something to undo; shortcuts run actions", () =>
    createRoot((dispose) => {
      const session = createSession(createPrefsStore(mergePrefs(undefined), false));
      const actions = createActions(session);
      expect(actions.get("edit.undo").enabled()).toBe(false);
      session.store.dispatch(setMeta, { title: "Renamed" });
      flush();
      expect(actions.get("edit.undo").enabled()).toBe(true);
      expect(actions.handleKey(key("z", { ctrlKey: true }))).toBe(true);
      flush();
      expect(session.store.model().meta.title).not.toBe("Renamed");
      // Unbound actions are disabled and do nothing.
      expect(actions.get("file.print").enabled()).toBe(false);
      dispose();
    }));

  test("view shortcuts emit view requests; create picks the kind and tool", () =>
    createRoot((dispose) => {
      const session = createSession(createPrefsStore(mergePrefs(undefined), false));
      const actions = createActions(session);
      const seen: unknown[] = [];
      session.ui.viewRequests.on((r) => seen.push(r));
      actions.handleKey(key("t"));
      expect(seen).toEqual([{ kind: "view", view: "top" }]);
      actions.get("create.cylinder").run();
      flush();
      expect(session.ui.tool()).toBe("create");
      expect(session.ui.create()).toEqual({ kind: "cylinder", size: 0.375 });
      expect(actions.get("create.cylinder").checked?.()).toBe(true);
      dispose();
    }));
});

describe("the shortcut reference [LIB-03]", () => {
  test("lists every command's keys, one row per command, and no key does two things", () => {
    const rows = shortcutList();
    const keys = rows.flatMap((r) => r.keys.split(" or "));
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of [
      "Ctrl+N",
      "Ctrl+Z",
      "Ctrl+Shift+V",
      "Ctrl+G",
      "Ctrl+Shift+G",
      "D",
      "E",
      "G",
      "H",
    ])
      expect(keys).toContain(k);
    expect(rows.find((r) => r.label === "Redo")?.keys).toBe("Ctrl+Y or Ctrl+Shift+Z");
    expect(rows.find((r) => r.keys === "U")?.label).toBe("Bottom (U = underside)");
    expect(new Set(rows.map((r) => r.group))).toEqual(
      new Set(["file", "edit", "view", "tool", "sel"]),
    );
  });
});
