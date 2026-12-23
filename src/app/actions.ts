/**
 * Actions: everything a menu item, toolbar button or shortcut can do (design §11.3, §12.2).
 * Features register their implementation with `bind`; until then an action shows disabled.
 */

import { type Accessor, createSignal } from "solid-js";
import { setSettings, setUcsOrigin } from "../commands/modelCommands.ts";
import { updateInstances } from "../commands/partCommands.ts";
import type { PartKind } from "../model/types.ts";
import { createClipboard, type PartsClipboard } from "./clipboard.ts";
import type { Session } from "./session.ts";
import { defaultCreateSpec, type ToolId, type ViewName } from "./ui.ts";

export interface Action {
  id: string;
  label: string;
  /** Display form, e.g. "Ctrl+Shift+Z". */
  shortcut?: string;
  /** Longer tooltip text [LIB-03]. */
  hint?: string;
  enabled: Accessor<boolean>;
  /** For toggles and radio-style choices. */
  checked?: Accessor<boolean>;
  /** The action is a toggle or a choice (its implementation reports a checked state). */
  isToggle: Accessor<boolean>;
  run(): void;
}

interface Impl {
  run(): void;
  enabled?: Accessor<boolean>;
  checked?: Accessor<boolean>;
}

export interface ActionRegistry {
  get(id: string): Action;
  all(): Action[];
  /** Provide or replace an action's implementation. */
  bind(id: string, impl: Impl): void;
  /** Run the action whose shortcut matches; true if one did. */
  handleKey(e: KeyboardEvent): boolean;
  /** The parts clipboard behind copy, cut, paste and delete. */
  clipboard: PartsClipboard;
}

interface Def {
  id: string;
  label: string;
  shortcut?: string;
  hint?: string;
}

const VIEW_KEYS: Record<ViewName, string> = {
  front: "F",
  back: "B",
  left: "L",
  right: "R",
  top: "T",
  bottom: "U",
  iso: "I",
};
const KINDS: [PartKind, string][] = [
  ["board", "Board"],
  ["panel", "Sheet panel"],
  ["cylinder", "Cylinder"],
  ["solid", "Tile or glass"],
];
const TOOLS: [ToolId, string, string?][] = [
  ["select", "Select", "Escape"],
  ["move", "Move", "M"],
  ["rotate", "Rotate", "Q"],
  ["duplicate", "Duplicate"],
  ["mirror", "Mirror"],
  ["joint", "Joint"],
  ["shape", "Shape edges"],
  ["dimension", "Dimension"],
  ["measure", "Measure"],
  ["origin", "Set origin"],
];

const DEFS: Def[] = [
  { id: "file.new", label: "New window", shortcut: "Ctrl+N" },
  { id: "file.open", label: "Open…", shortcut: "Ctrl+O" },
  { id: "file.save", label: "Save", shortcut: "Ctrl+S" },
  { id: "file.saveAs", label: "Save As…", shortcut: "Ctrl+Shift+S" },
  { id: "file.print", label: "Print…" },
  { id: "file.settings", label: "Model settings…" },
  { id: "edit.undo", label: "Undo", shortcut: "Ctrl+Z" },
  { id: "edit.redo", label: "Redo", shortcut: "Ctrl+Y" },
  { id: "edit.redo2", label: "Redo", shortcut: "Ctrl+Shift+Z" },
  { id: "edit.cut", label: "Cut", shortcut: "Ctrl+X" },
  { id: "edit.copy", label: "Copy", shortcut: "Ctrl+C" },
  { id: "edit.paste", label: "Paste", shortcut: "Ctrl+V", hint: "Paste in place" },
  {
    id: "edit.pasteAtCursor",
    label: "Paste at cursor",
    shortcut: "Ctrl+Shift+V",
    hint: "Paste with the parts' corner at the pointer",
  },
  { id: "edit.duplicate", label: "Duplicate", shortcut: "Ctrl+D" },
  { id: "edit.delete", label: "Delete", shortcut: "Delete" },
  { id: "edit.selectAll", label: "Select all", shortcut: "Ctrl+A" },
  { id: "edit.preferences", label: "Preferences…" },
  ...(Object.entries(VIEW_KEYS) as [ViewName, string][]).map(([v, key]) => ({
    id: `view.${v}`,
    label: v === "iso" ? "Iso" : v[0]?.toUpperCase() + v.slice(1),
    shortcut: key,
    hint: v === "bottom" ? "Bottom (U = underside)" : undefined,
  })),
  { id: "view.fit", label: "Zoom to fit", shortcut: "Z" },
  { id: "view.fitSelection", label: "Zoom to selection", shortcut: "Shift+Z" },
  { id: "view.layout.single", label: "One view" },
  { id: "view.layout.side", label: "Two views" },
  { id: "view.layout.quad", label: "Four views" },
  { id: "view.dimensions", label: "Dimensions", shortcut: "D" },
  { id: "view.xray", label: "X-ray", shortcut: "X" },
  { id: "view.jointHighlight", label: "Highlight joints" },
  { id: "view.panel.parts", label: "Parts pane" },
  { id: "view.panel.properties", label: "Properties pane" },
  { id: "view.panel.problems", label: "Problems drawer" },
  ...KINDS.map(([kind, label]) => ({
    id: `create.${kind}`,
    label,
    hint: `Create a ${label.toLowerCase()}: pick the stock size, then drag in a view`,
  })),
  ...TOOLS.map(([tool, label, shortcut]) => ({ id: `tool.${tool}`, label, shortcut })),
  { id: "sel.hide", label: "Hide", hint: "Hide the selected parts" },
  { id: "sel.isolate", label: "Isolate", hint: "Show only the selected parts" },
  {
    id: "sel.lock",
    label: "Lock",
    hint: "Lock the selected parts against edits (again to unlock)",
  },
  { id: "view.showAll", label: "Show all parts" },
  {
    id: "tools.resetOrigin",
    label: "Reset origin",
    hint: "Put the origin back at the model's zero",
  },
  {
    id: "edit.sketchMode",
    label: "Sketch mode",
    hint: "Sketch mode: parts may pass through each other; overlaps are still flagged",
  },
  { id: "tools.cutList", label: "Cut list…" },
  { id: "tools.checkModel", label: "Check model" },
  { id: "help.shortcuts", label: "Shortcuts and pen reference" },
  { id: "help.about", label: "About Emmenwood Designer" },
];

/** "Ctrl+Shift+Z" → a matcher. Ctrl also matches ⌘. Single letters ignore case. */
export function shortcutMatches(
  shortcut: string,
  e: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">,
): boolean {
  const parts = shortcut.split("+");
  const key = parts[parts.length - 1] ?? "";
  const ctrl = parts.includes("Ctrl");
  const shift = parts.includes("Shift");
  if (ctrl !== (e.ctrlKey || e.metaKey) || shift !== e.shiftKey || e.altKey) return false;
  return e.key.length === 1 ? e.key.toUpperCase() === key.toUpperCase() : e.key === key;
}

export function createActions(session: Session): ActionRegistry {
  const impls = new Map<string, Impl>();
  const [version, setVersion] = createSignal(0);
  const defs = new Map(DEFS.map((d) => [d.id, d]));

  const make = (d: Def): Action => ({
    ...d,
    enabled: () => {
      version();
      const impl = impls.get(d.id);
      return !!impl && (impl.enabled?.() ?? true);
    },
    checked: () => {
      version();
      return impls.get(d.id)?.checked?.() ?? false;
    },
    isToggle: () => {
      version();
      return !!impls.get(d.id)?.checked;
    },
    run: () => {
      const impl = impls.get(d.id);
      if (impl && (impl.enabled?.() ?? true)) impl.run();
    },
  });
  const actions = new Map(DEFS.map((d) => [d.id, make(d)]));

  const clipboard = createClipboard(session);
  const registry: ActionRegistry = {
    clipboard,
    get(id) {
      const a = actions.get(id);
      if (!a) throw new Error(`Unknown action ${id}`);
      return a;
    },
    all: () => [...actions.values()],
    bind(id, impl) {
      if (!defs.has(id)) throw new Error(`Unknown action ${id}`);
      impls.set(id, impl);
      setVersion((v) => v + 1);
    },
    handleKey(e) {
      for (const a of actions.values()) {
        if (a.shortcut && shortcutMatches(a.shortcut, e) && a.enabled()) {
          a.run();
          return true;
        }
      }
      return false;
    },
  };

  // ---- Built-in implementations -------------------------------------------------------------
  const { store, prefs, ui } = session;
  registry.bind("edit.undo", { run: () => store.undo(), enabled: store.canUndo });
  registry.bind("edit.redo", { run: () => store.redo(), enabled: store.canRedo });
  registry.bind("edit.redo2", { run: () => store.redo(), enabled: store.canRedo });
  for (const v of Object.keys(VIEW_KEYS) as ViewName[])
    registry.bind(`view.${v}`, { run: () => ui.viewRequests.emit({ kind: "view", view: v }) });
  registry.bind("view.fit", { run: () => ui.viewRequests.emit({ kind: "fit" }) });
  registry.bind("view.fitSelection", { run: () => ui.viewRequests.emit({ kind: "fitSelection" }) });
  for (const layout of ["single", "side", "quad"] as const)
    registry.bind(`view.layout.${layout}`, {
      run: () =>
        prefs.update((p) => {
          p.layout.viewports = layout;
        }),
      checked: () => prefs.prefs().layout.viewports === layout,
    });
  registry.bind("view.dimensions", {
    run: () => ui.setDimensionsVisible(!ui.dimensionsVisible()),
    checked: ui.dimensionsVisible,
  });
  registry.bind("view.xray", { run: () => ui.setXray(!ui.xray()), checked: ui.xray });
  registry.bind("view.jointHighlight", {
    run: () => ui.setJointHighlight(!ui.jointHighlight()),
    checked: ui.jointHighlight,
  });
  for (const [pane, key] of [
    ["parts", "leftOpen"],
    ["properties", "rightOpen"],
    ["problems", "bottomOpen"],
  ] as const)
    registry.bind(`view.panel.${pane}`, {
      run: () =>
        prefs.update((p) => {
          p.layout[key] = !p.layout[key];
        }),
      checked: () => prefs.prefs().layout[key],
    });
  for (const [kind] of KINDS)
    registry.bind(`create.${kind}`, {
      run: () => {
        if (ui.create().kind !== kind)
          ui.setCreate(defaultCreateSpec(kind, store.current().settings.units));
        ui.setTool("create");
      },
      checked: () => ui.tool() === "create" && ui.create().kind === kind,
    });
  // Esc: leave the active tool, or clear the selection when already selecting [SEL-10].
  registry.bind("tool.select", {
    run: () => (ui.tool() === "select" ? session.selection.clear() : ui.setTool("select")),
    checked: () => ui.tool() === "select",
  });
  // Viewport tools built so far; the rest stay disabled until their phase.
  for (const tool of ["origin", "joint", "duplicate", "mirror"] as const)
    registry.bind(`tool.${tool}`, {
      run: () => ui.setTool(ui.tool() === tool ? "select" : tool),
      checked: () => ui.tool() === tool,
    });
  const selected = () => session.selection.instances();
  const hasSelection = () => selected().length > 0;
  // Ctrl+D starts the Duplicate tool on the selection [DUP-01].
  registry.bind("edit.duplicate", {
    run: () => ui.setTool("duplicate"),
    enabled: hasSelection,
  });
  registry.bind("sel.hide", {
    run: () => store.dispatch(updateInstances, { insts: selected(), changes: { visible: false } }),
    enabled: hasSelection,
  });
  registry.bind("sel.isolate", { run: () => ui.setIsolated(selected()), enabled: hasSelection });
  registry.bind("sel.lock", {
    run: () => {
      const m = store.current();
      const anyUnlocked = selected().some((id) => !m.instances[id]?.locked);
      store.dispatch(updateInstances, { insts: selected(), changes: { locked: anyUnlocked } });
    },
    enabled: hasSelection,
  });
  // Sketch mode suspends collision prevention [COLL-07].
  registry.bind("edit.sketchMode", {
    run: () => store.dispatch(setSettings, { sketchMode: !store.current().settings.sketchMode }),
    checked: () => store.model().settings.sketchMode,
  });
  registry.bind("tools.resetOrigin", {
    run: () => store.dispatch(setUcsOrigin, { origin: [0, 0, 0] }),
    enabled: () => store.model().ucsOrigin.some((v) => v !== 0),
  });
  registry.bind("view.showAll", {
    run: () => {
      ui.setIsolated(undefined);
      const hidden = Object.values(store.current().instances)
        .filter((i) => !i.visible)
        .map((i) => i.id);
      if (hidden.length)
        store.dispatch(updateInstances, { insts: hidden, changes: { visible: true } });
    },
  });
  const someSelected = () => session.selection.instances().length > 0;
  registry.bind("edit.copy", { run: () => clipboard.copy(), enabled: someSelected });
  registry.bind("edit.cut", { run: () => clipboard.cut(), enabled: someSelected });
  registry.bind("edit.delete", { run: () => clipboard.remove(), enabled: someSelected });
  registry.bind("edit.paste", { run: () => void clipboard.pasteFromSystem(false) });
  registry.bind("edit.pasteAtCursor", { run: () => void clipboard.pasteFromSystem(true) });
  registry.bind("edit.selectAll", {
    run: () => {
      const iso = ui.isolated();
      const ids = Object.values(store.current().instances).filter(
        (i) => i.visible && (!iso || iso.has(i.id)),
      );
      session.selection.set(ids.map((i) => ({ kind: "inst", id: i.id })));
    },
  });
  return registry;
}

export const VIEW_SHORTCUTS = VIEW_KEYS;
