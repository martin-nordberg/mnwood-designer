/**
 * Actions: everything a menu item, toolbar button or shortcut can do (design §11.3, §12.2).
 * Features register their implementation with `bind`; until then an action shows disabled.
 */

import { type Accessor, createSignal } from "solid-js";
import { createAssembly, dissolveAssembly } from "../commands/assemblyCommands.ts";
import { deleteParts } from "../commands/clipboardCommands.ts";
import { restoreDims } from "../commands/dimCommands.ts";
import { removeJoints } from "../commands/jointCommands.ts";
import { makeUnique } from "../commands/linkCommands.ts";
import { setSettings, setUcsOrigin } from "../commands/modelCommands.ts";
import { createPart, removeShaping, updateInstances } from "../commands/partCommands.ts";
import { defaultBentLam } from "../geometry/parts/bentLam.ts";
import { defaultProfile } from "../geometry/parts/profile.ts";
import { defaultTurned } from "../geometry/parts/turned.ts";
import { parentAsm } from "../model/assemblies.ts";
import { newId } from "../model/ids.ts";
import { modelBox } from "../model/transforms.ts";
import type { CreatableKind, DefId, ItemRef, Quat, ShapingOpId, Vec3 } from "../model/types.ts";
import { sheetsOf } from "../outputs/sheets/layout.ts";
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

export const VIEW_KEYS: Record<ViewName, string> = {
  front: "F",
  back: "B",
  left: "L",
  right: "R",
  top: "T",
  bottom: "U",
  iso: "I",
};
const KINDS: [CreatableKind, string][] = [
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
  ["section", "Section", "S"],
];

const DEFS: Def[] = [
  { id: "file.new", label: "New window", shortcut: "Ctrl+N" },
  {
    id: "file.newFromTemplate",
    label: "New from template…",
    hint: "A blank model in inches or millimetres, or one of the examples [LIB-01]",
  },
  { id: "file.open", label: "Open…", shortcut: "Ctrl+O" },
  { id: "file.save", label: "Save", shortcut: "Ctrl+S" },
  { id: "file.saveAs", label: "Save As…", shortcut: "Ctrl+Shift+S" },
  { id: "file.print", label: "Print drawings…" },
  { id: "file.exportOutlineSvg", label: "Export part outline as SVG…" },
  { id: "file.exportOutlineDxf", label: "Export part outline as DXF…" },
  { id: "file.savePng", label: "Save view as PNG…" },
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
  {
    id: "view.perspective",
    label: "Perspective",
    shortcut: "P",
    hint: "Draw the view in perspective (a standard view turns to iso) [VIEW-01]",
  },
  {
    id: "view.closer",
    label: "Closer",
    shortcut: "[",
    hint: "Perspective views: view from closer, for stronger perspective",
  },
  {
    id: "view.farther",
    label: "Farther",
    shortcut: "]",
    hint: "Perspective views: view from farther away, for flatter perspective",
  },
  {
    id: "view.sectionToggle",
    label: "Section on/off",
    shortcut: "Shift+S",
    hint: "Turn the active view's section plane off, or back on where it was [VIEW-09]",
  },
  { id: "view.layout.single", label: "One view" },
  { id: "view.layout.side", label: "Two views" },
  { id: "view.layout.quad", label: "Four views" },
  { id: "view.dimensions", label: "Dimensions", shortcut: "D" },
  {
    id: "view.restoreDims",
    label: "Restore auto dimensions",
    hint: "Bring back deleted dimensions and put moved ones back: for the selected parts, or all",
  },
  { id: "view.xray", label: "X-ray", shortcut: "X" },
  { id: "view.hiddenLine", label: "Hidden lines", shortcut: "H" },
  { id: "view.textures", label: "Wood grain textures" },
  { id: "view.explode", label: "Exploded view", shortcut: "E" },
  {
    id: "view.saved",
    label: "Saved views…",
    hint: "Save the view (direction, zoom, parts shown, explode, X-ray, section) to come back to, or draw on a sheet [VIEW-08]",
  },
  { id: "view.grain", label: "Grain arrows", shortcut: "G" },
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
  {
    id: "create.profile",
    label: "Shaped part",
    hint: "A part cut to a curved outline: shaped sides, bracket feet [PART-05]",
  },
  {
    id: "create.bentLam",
    label: "Bent lamination",
    hint: "Plies glued up over a form to a curve: bowed aprons, chair parts [PART-06]",
  },
  {
    id: "create.turned",
    label: "Turned part",
    hint: "A turned leg or spindle, with square sections for joinery [PART-04]",
  },
  {
    id: "create.frameAndPanel",
    label: "Frame and panel…",
    hint: "Stiles, rails and a panel in a groove, joined, as an assembly [JOIN-T22]",
  },
  {
    id: "sel.arrayLinear",
    label: "Linear array…",
    hint: "Linked copies of the selection in a row [DUP-05]",
  },
  {
    id: "sel.arrayPolar",
    label: "Polar array…",
    hint: "Linked copies of the selection around an axis [DUP-06]",
  },
  {
    id: "sel.align",
    label: "Align and distribute…",
    hint: "Make faces flush, line up centers, or space parts evenly [SEL-19]",
  },
  {
    id: "sel.group",
    label: "Group into assembly",
    shortcut: "Ctrl+G",
    hint: "Put the selected parts and assemblies in a new assembly [ORG-01]",
  },
  {
    id: "sel.ungroup",
    label: "Ungroup",
    shortcut: "Ctrl+Shift+G",
    hint: "Dissolve the selected assembly; its parts stay where they are",
  },
  {
    id: "sel.selectAssembly",
    label: "Select assembly",
    hint: "Select the assembly holding the selection (again for the next one up)",
  },
  {
    id: "sel.saveToLibrary",
    label: "Save to library…",
    hint: "Keep the selected assembly or parts in your library, for any model [ORG-03]",
  },
  { id: "sel.hide", label: "Hide", hint: "Hide the selected parts" },
  { id: "sel.isolate", label: "Isolate", hint: "Show only the selected parts" },
  {
    id: "sel.makeUnique",
    label: "Make unique",
    hint: "Unlink the selected copy: it gets its own size, joints and shaping [DUP-09]",
  },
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
  { id: "tools.hardwareList", label: "Hardware list…" },
  {
    id: "create.hardware",
    label: "Hardware…",
    hint: "Hinges, pulls, slides, screws, tabletop fasteners, shelf pins, casters [HW-01]",
  },
  { id: "tools.roughList", label: "Rough lumber…" },
  {
    id: "tools.cutting",
    label: "Stock and cutting diagrams…",
    hint: "The boards and sheets on hand, and the parts laid out on them [OUT-10]",
  },
  { id: "tools.palettes", label: "Paint palettes…" },
  {
    id: "tools.library",
    label: "Library…",
    hint: "Insert saved assemblies; manage them and your joint presets [LIB-02]",
  },
  { id: "tools.drawings", label: "Drawings…" },
  { id: "tools.checkModel", label: "Check model" },
  { id: "help.shortcuts", label: "Shortcuts and pen reference" },
  {
    id: "help.expressKeys",
    label: "ExpressKey card",
    hint: "Recommended Intuos ExpressKey settings, to print [INPUT-17]",
  },
  { id: "help.about", label: "About Emmenwood Designer" },
];

/**
 * Every keyboard shortcut, for the reference under Help [LIB-03]: by menu (the id's prefix), one
 * row per command, with its keys ("Ctrl+Y or Ctrl+Shift+Z"). Made from the commands themselves,
 * so the reference can't drift from what the keys do.
 */
export function shortcutList(): { group: string; keys: string; label: string }[] {
  const rows: { group: string; keys: string; label: string }[] = [];
  for (const d of DEFS) {
    if (!d.shortcut) continue;
    const group = d.id.split(".")[0] ?? "";
    // A view's hint says more than its name; the requirement ID it ends with is not for the reader.
    const label =
      d.hint && d.id.startsWith("view.") ? d.hint.replace(/\s*\[[A-Z]+-\d+\]$/, "") : d.label;
    const same = rows.find((r) => r.group === group && r.label === label);
    if (same) same.keys += ` or ${d.shortcut}`;
    else rows.push({ group, keys: d.shortcut, label });
  }
  return rows;
}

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
  registry.bind("file.savePng", {
    run: () =>
      ui.viewRequests.emit({
        kind: "capture",
        done: (png) =>
          void Promise.all([png, import("../ui/saveText.ts")])
            .then(([blob, { FILE_TYPES, saveBlob }]) =>
              saveBlob(store.current().meta.title || "View", FILE_TYPES.png, blob),
            )
            .then((r) => {
              if (r === "saved") ui.notify("View saved as PNG");
            })
            .catch((e: Error) => ui.notify(`The view couldn't be saved: ${e.message}`, "error")),
      }),
  });
  registry.bind("view.fitSelection", { run: () => ui.viewRequests.emit({ kind: "fitSelection" }) });
  const inPerspective = () => ui.activeView()?.perspective === true;
  registry.bind("view.perspective", {
    run: () => ui.viewRequests.emit({ kind: "perspective", on: !inPerspective() }),
    checked: inPerspective,
  });
  registry.bind("view.closer", {
    run: () => ui.viewRequests.emit({ kind: "distance", step: -1 }),
    enabled: inPerspective,
  });
  registry.bind("view.farther", {
    run: () => ui.viewRequests.emit({ kind: "distance", step: 1 }),
    enabled: inPerspective,
  });
  const section = () => ui.activeView()?.section;
  registry.bind("view.sectionToggle", {
    run: () => ui.viewRequests.emit({ kind: "section", change: { op: "toggle" } }),
    enabled: () => section() !== undefined,
    checked: () => section()?.on === true,
  });
  for (const layout of ["single", "side", "quad"] as const)
    registry.bind(`view.layout.${layout}`, {
      run: () =>
        prefs.update((p) => {
          p.layout.viewports = layout;
        }),
      checked: () => prefs.prefs().layout.viewports === layout,
    });
  registry.bind("edit.preferences", {
    // Loaded on demand: the form is UI, and this module also runs in unit tests.
    run: () =>
      void import("../ui/dialogs/preferences.tsx").then(({ PreferencesForm }) =>
        session.dialogs.ask({
          title: "Preferences",
          body: () => PreferencesForm({ prefs: session.prefs }),
          buttons: [{ label: "Done", value: "done", primary: true }],
          dismissValue: "done",
        }),
      ),
  });
  registry.bind("view.saved", {
    run: () =>
      void import("../ui/dialogs/savedViews.tsx").then(({ runSavedViewsDialog }) =>
        runSavedViewsDialog(session),
      ),
  });
  registry.bind("file.settings", {
    // The model properties (shown when nothing is selected), as a dialog.
    run: () =>
      void import("../ui/properties/ModelProperties.tsx").then(({ ModelProperties }) =>
        session.dialogs.ask({
          title: "Model settings",
          body: () => ModelProperties(),
          buttons: [{ label: "Done", value: "done", primary: true }],
          dismissValue: "done",
        }),
      ),
  });
  registry.bind("file.new", { run: () => session.files.newWindow() });
  registry.bind("file.newFromTemplate", {
    run: () =>
      void import("../ui/dialogs/templates.tsx").then(({ runTemplateDialog }) =>
        runTemplateDialog(session),
      ),
  });
  registry.bind("file.open", { run: () => void session.files.open() });
  registry.bind("file.save", { run: () => void session.files.save() });
  registry.bind("file.saveAs", { run: () => void session.files.saveAs() });
  registry.bind("file.print", {
    run: () =>
      void Promise.all([import("../ui/sheets/print.tsx"), import("../ui/sheets/lineWork.ts")]).then(
        ([{ printSheets }, { createLineWork }]) => {
          const m = store.current();
          return printSheets(m, sheetsOf(m), createLineWork(session)).catch((e: Error) =>
            ui.notify(e.message, "error"),
          );
        },
      ),
    enabled: () => sheetsOf(store.model()).length > 0,
  });
  for (const format of ["svg", "dxf"] as const)
    registry.bind(format === "svg" ? "file.exportOutlineSvg" : "file.exportOutlineDxf", {
      run: () => {
        const [inst] = session.selection.instances();
        if (inst)
          void import("../ui/sheets/exporting.ts").then(({ exportOutline }) =>
            exportOutline(session, inst, format),
          );
      },
      enabled: () => session.selection.instances().length === 1,
    });
  registry.bind("view.restoreDims", {
    run: () => {
      const m = store.current();
      const ids = session.selection.instances();
      const match = ids.flatMap((id) => [id, m.instances[id]?.defId ?? id]);
      const r = store.dispatch(restoreDims, { match });
      if (!r.ok) ui.notify(r.error);
    },
    enabled: () => Object.keys(store.model().dimensions.overrides).length > 0,
  });
  registry.bind("view.dimensions", {
    run: () => ui.setDimensionsVisible(!ui.dimensionsVisible()),
    checked: ui.dimensionsVisible,
  });
  registry.bind("view.xray", { run: () => ui.setXray(!ui.xray()), checked: ui.xray });
  let lastExplode = 0.5;
  registry.bind("view.explode", {
    run: () => {
      if (ui.explode() > 0) {
        lastExplode = ui.explode();
        ui.setExplode(0);
      } else ui.setExplode(lastExplode);
    },
    checked: () => ui.explode() > 0,
  });
  registry.bind("view.hiddenLine", {
    run: () => ui.setHiddenLine(!ui.hiddenLine()),
    checked: ui.hiddenLine,
  });
  registry.bind("view.textures", {
    run: () =>
      prefs.update((p) => {
        p.appearance = p.appearance === "texture" ? "flat" : "texture";
      }),
    checked: () => prefs.prefs().appearance === "texture",
  });
  registry.bind("view.grain", {
    run: () => ui.setGrainArrows(!ui.grainArrows()),
    checked: ui.grainArrows,
  });
  registry.bind("tools.roughList", {
    run: () =>
      void import("../ui/dialogs/roughList.tsx").then(({ RoughListView }) =>
        session.dialogs.ask({
          title: "Rough lumber",
          wide: true,
          body: () => RoughListView({ session }),
          buttons: [{ label: "Close", value: "close", primary: true }],
          dismissValue: "close",
        }),
      ),
  });
  registry.bind("tools.cutting", {
    run: () =>
      void import("../ui/dialogs/cutting.tsx").then(({ CuttingView }) =>
        session.dialogs.ask({
          title: "Stock and cutting diagrams",
          wide: true,
          body: () => CuttingView({ session }),
          buttons: [{ label: "Close", value: "close", primary: true }],
          dismissValue: "close",
        }),
      ),
  });
  registry.bind("tools.cutList", {
    // Loaded on demand, like Preferences.
    run: () =>
      void import("../ui/dialogs/cutList.tsx").then(({ CutListView }) =>
        session.dialogs.ask({
          title: "Cut list",
          wide: true,
          body: () => CutListView({ session }),
          buttons: [{ label: "Close", value: "close", primary: true }],
          dismissValue: "close",
        }),
      ),
  });
  registry.bind("tools.hardwareList", {
    run: () =>
      void import("../ui/dialogs/hardware.tsx").then(({ HardwareListView }) =>
        session.dialogs.ask({
          title: "Hardware list",
          wide: true,
          body: () => HardwareListView({ session }),
          buttons: [{ label: "Close", value: "close", primary: true }],
          dismissValue: "close",
        }),
      ),
  });
  registry.bind("create.hardware", {
    run: async () => {
      const { runInsertHardware } = await import("../ui/dialogs/hardware.tsx");
      const inst = await runInsertHardware(session);
      if (inst) session.selection.set([{ kind: "inst", id: inst }]);
    },
  });
  registry.bind("tools.drawings", {
    run: () =>
      void import("../ui/sheets/SheetEditor.tsx").then(({ SheetEditor }) =>
        session.dialogs.ask({
          title: "Drawings",
          wide: true,
          body: () => SheetEditor(),
          buttons: [{ label: "Close", value: "close", primary: true }],
          dismissValue: "close",
        }),
      ),
  });
  registry.bind("sel.saveToLibrary", {
    run: async () => {
      const [{ askText }, lib] = await Promise.all([
        import("../ui/dialogs/prompt.tsx"),
        import("./libraryActions.ts"),
      ]);
      const name = await askText(session.dialogs, {
        title: "Save to library",
        label: "Name",
        value: lib.suggestedName(session),
        ok: "Save",
      });
      if (!name) return;
      const item = lib.saveSelectionToLibrary(session, name);
      if (item) ui.notify(`Saved ${item.name} to the library`);
    },
    enabled: () => session.selection.instances().length > 0,
  });
  registry.bind("tools.library", {
    run: () =>
      void Promise.all([import("../ui/dialogs/library.tsx"), import("./libraryActions.ts")]).then(
        ([{ LibraryManager }, lib]) =>
          session.dialogs.ask({
            title: "Library",
            wide: true,
            body: () =>
              LibraryManager({
                library: session.library,
                notify: (m, kind) => ui.notify(m, kind),
                onInsert: (item) => {
                  if (lib.insertFromLibrary(session, item)) session.dialogs.answer("close");
                },
              }),
            buttons: [{ label: "Close", value: "close", primary: true }],
            dismissValue: "close",
          }),
      ),
  });
  registry.bind("tools.palettes", {
    run: () =>
      void import("../ui/dialogs/palettes.tsx").then(({ PaletteManager }) =>
        session.dialogs.ask({
          title: "Paint palettes",
          wide: true,
          body: () =>
            PaletteManager({
              palettes: session.palettes,
              notify: (m) => session.ui.notify(m, "info"),
            }),
          buttons: [{ label: "Done", value: "done", primary: true }],
          dismissValue: "done",
        }),
      ),
  });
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
  for (const tool of [
    "origin",
    "joint",
    "duplicate",
    "mirror",
    "shape",
    "measure",
    "section",
  ] as const)
    registry.bind(`tool.${tool}`, {
      run: () => ui.setTool(ui.tool() === tool ? "select" : tool),
      checked: () => ui.tool() === tool,
    });
  const selected = () => session.selection.instances();
  const hasSelection = () => selected().length > 0;
  /** Selected joints and shaping ops (from the parts tree), each shaping op once per definition. */
  const selectedFeatures = () => {
    const m = store.model();
    const items = session.selection.items();
    const joints = items.flatMap((s) => (s.kind === "joint" ? [s.id] : []));
    const ops = new Map<string, { def: DefId; op: ShapingOpId }>();
    for (const s of items) {
      const def = s.kind === "shaping" ? m.instances[s.inst]?.defId : undefined;
      if (s.kind === "shaping" && def) ops.set(`${def}:${s.op}`, { def, op: s.op });
    }
    return { joints, shaping: [...ops.values()] };
  };
  /** Delete selected joints and shaping ops (keeping their parts) as one undo step. */
  const deleteFeatures = () => {
    const { joints, shaping } = selectedFeatures();
    if (!joints.length && !shaping.length) return;
    const n = joints.length + shaping.length;
    const label = !shaping.length
      ? joints.length === 1
        ? "Delete joint"
        : `Delete ${joints.length} joints`
      : `Delete ${n} item${n === 1 ? "" : "s"}`;
    const r = store.group(
      label,
      (dispatch) =>
        (!joints.length || dispatch(removeJoints, { joints }).ok) &&
        shaping.every((s) => dispatch(removeShaping, s).ok),
    );
    if (!r.ok) ui.notify(r.error, "error");
    else
      session.selection.set(
        session.selection.items().filter((s) => s.kind !== "joint" && s.kind !== "shaping"),
      );
  };
  /** Delete: a linked copy asks "this one or all of them" [DUP-07.3]. */
  const deleteSelection = async () => {
    deleteFeatures();
    const m = store.current();
    const ids = selected();
    if (!ids.length) return clipboard.remove();
    const chosen = new Set(ids);
    const groups = new Set(ids.flatMap((id) => m.instances[id]?.link?.groupId ?? []));
    const partners = Object.values(m.instances).filter(
      (i) => i.link && groups.has(i.link.groupId) && !chosen.has(i.id),
    );
    if (!partners.length) return clipboard.remove();
    const all = ids.length + partners.length;
    const answer = await session.dialogs.ask({
      title: "Delete linked copies?",
      message: `${ids.length === 1 ? "This part has" : "These parts have"} ${partners.length} more linked ${partners.length === 1 ? "copy" : "copies"}.`,
      buttons: [
        { label: ids.length === 1 ? "This one" : "These ones", value: "one", primary: true },
        { label: `All ${all}`, value: "all" },
        { label: "Cancel", value: "cancel" },
      ],
      dismissValue: "cancel",
    });
    if (answer === "cancel") return false;
    const r = store.dispatch(deleteParts, {
      insts: answer === "all" ? [...ids, ...partners.map((p) => p.id)] : ids,
    });
    if (!r.ok) {
      ui.notify(r.error, "error");
      return false;
    }
    session.selection.clear();
    return true;
  };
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
  // Arrays [DUP-05, DUP-06]: a dialog that previews the copies; they end up selected.
  const runArray = async (kind: "linear" | "polar") => {
    const insts = selected();
    if (!insts.length) return;
    const before = store.current();
    const { runArrayDialog } = await import("../ui/dialogs/arrays.tsx");
    if (!(await runArrayDialog(session, kind, insts))) return;
    const copies = Object.keys(store.current().instances).filter((id) => !before.instances[id]);
    session.selection.set(copies.map((id) => ({ kind: "inst" as const, id })));
  };
  registry.bind("sel.arrayLinear", { run: () => void runArray("linear"), enabled: hasSelection });
  // Curved and turned parts [PART-04..06]: placed beside the model, standing, then shaped in
  // the properties.
  const insertShaped = (kind: "turned" | "profile" | "bentLam") => {
    const cur = store.current();
    const units = cur.settings.units;
    const box = Object.keys(cur.instances).length ? modelBox(cur) : undefined;
    const room = units === "in" ? 2 : 50;
    const S = Math.SQRT1_2;
    const x0 = box ? box.max.x + room : cur.ucsOrigin[0];
    const y0 = box ? box.min.y : cur.ucsOrigin[1];
    const ids = { def: newId(), inst: newId() };
    const shaped =
      kind === "turned"
        ? (() => {
            const shape = defaultTurned(units);
            // Standing: L up, W back, T toward −X.
            return {
              kind,
              shape,
              position: [x0 + shape.diameter, y0, cur.ucsOrigin[2]] as Vec3,
              rotation: [0, -S, 0, S] as Quat,
            };
          })()
        : kind === "bentLam"
          ? (() => {
              const shape = defaultBentLam(units);
              // An apron: plan in X–Y, T up.
              return {
                kind,
                shape,
                position: [x0, y0, cur.ucsOrigin[2]] as Vec3,
                rotation: [0, 0, 0, 1] as Quat,
              };
            })()
          : (() => {
              const shape = defaultProfile(units);
              // Standing: L along X, W up, T toward −Y.
              return {
                kind,
                shape,
                position: [x0, y0 + shape.thickness, cur.ucsOrigin[2]] as Vec3,
                rotation: [S, 0, 0, S] as Quat,
              };
            })();
    const r = store.dispatch(createPart, {
      kind: shaped.kind,
      shape: shaped.shape,
      placement: { position: shaped.position, rotation: shaped.rotation, mirrored: false },
      ids,
    } as Parameters<typeof createPart.apply>[1]);
    if (!r.ok) return void ui.notify(r.error, "error");
    session.selection.set([{ kind: "inst", id: ids.inst }]);
  };
  registry.bind("create.turned", { run: () => insertShaped("turned") });
  registry.bind("create.profile", { run: () => insertShaped("profile") });
  registry.bind("create.bentLam", { run: () => insertShaped("bentLam") });
  // The frame-and-panel generator [JOIN-T22]: the new assembly ends up selected.
  registry.bind("create.frameAndPanel", {
    run: async () => {
      const { runFrameAndPanelDialog } = await import("../ui/dialogs/frameAndPanel.tsx");
      const asm = await runFrameAndPanelDialog(session);
      if (asm) session.selection.set([{ kind: "asm", id: asm }]);
    },
  });
  registry.bind("sel.arrayPolar", { run: () => void runArray("polar"), enabled: hasSelection });
  registry.bind("sel.align", {
    run: async () => {
      const { runAlignDialog } = await import("../ui/dialogs/align.tsx");
      await runAlignDialog(session, selected());
    },
    enabled: () => selected().length >= 2,
  });
  // Assemblies [ORG-01].
  const selectedRefs = (): ItemRef[] =>
    session.selection
      .items()
      .flatMap((s) => (s.kind === "inst" || s.kind === "asm" ? [{ kind: s.kind, id: s.id }] : []));
  registry.bind("sel.group", {
    run: () => {
      const used = new Set(Object.values(store.current().assemblies).map((a) => a.name));
      let n = 1;
      while (used.has(`Assembly ${n}`)) n++;
      const id = newId();
      const r = store.dispatch(createAssembly, {
        items: selectedRefs(),
        name: `Assembly ${n}`,
        id,
      });
      if (!r.ok) ui.notify(r.error, "error");
      else session.selection.set([{ kind: "asm", id }]);
    },
    enabled: () => selectedRefs().length > 0,
  });
  const selectedAsms = () =>
    session.selection.items().flatMap((s) => (s.kind === "asm" ? [s.id] : []));
  registry.bind("sel.ungroup", {
    run: () => {
      const m = store.current();
      const children = selectedAsms().flatMap((a) => m.assemblies[a]?.children ?? []);
      const r = store.group("Ungroup", (dispatch) =>
        selectedAsms().every((asm) => dispatch(dissolveAssembly, { asm }).ok),
      );
      if (!r.ok) ui.notify(r.error, "error");
      else session.selection.set(children.map((c) => ({ kind: c.kind, id: c.id })));
    },
    enabled: () => selectedAsms().length > 0,
  });
  const holder = () => {
    const first = selectedRefs()[0];
    return first ? parentAsm(store.model(), first) : undefined;
  };
  registry.bind("sel.selectAssembly", {
    run: () => {
      const a = holder();
      if (a) session.selection.set([{ kind: "asm", id: a }]);
    },
    enabled: () => !!holder(),
  });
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
  // Parts, and joints and shaping ops picked in the parts tree [UI-01].
  registry.bind("edit.delete", {
    run: () => void deleteSelection(),
    enabled: () => {
      const f = selectedFeatures();
      return someSelected() || f.joints.length > 0 || f.shaping.length > 0;
    },
  });
  registry.bind("sel.makeUnique", {
    run: () => {
      for (const id of selected()) {
        const r = store.dispatch(makeUnique, { inst: id });
        if (!r.ok) ui.notify(r.error, "error");
      }
    },
    enabled: () => selected().some((id) => !!store.model().instances[id]?.link),
  });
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
