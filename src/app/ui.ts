/**
 * Per-window UI state that is never part of undo [HIST-03]: the active tool, what the Create
 * tool makes, display toggles, and requests to the viewports.
 */

import { type Accessor, createSignal } from "solid-js";
import {
  boardThicknesses,
  cylinderDiameters,
  sheetThicknesses,
  solidThicknesses,
} from "../data/index.ts";
import type {
  CreatableKind,
  EdgeOpType,
  InstId,
  JointTypeId,
  MaterialRef,
  SavedView,
  SectionPlane,
  Units,
} from "../model/types.ts";
import type { SelItem } from "./selection.ts";

export type ToolId =
  | "select"
  | "create"
  | "move"
  | "rotate"
  | "mirror"
  | "duplicate"
  | "joint"
  | "shape"
  | "dimension"
  | "measure"
  | "origin"
  | "section";

export type ViewName = "front" | "back" | "left" | "right" | "top" | "bottom" | "iso";

export type ShapeType = EdgeOpType | "taper" | "arc" | "raisedPanel" | "hole";

export interface CreateSpec {
  kind: CreatableKind;
  /** Thickness for boards, panels and solids; diameter for cylinders. */
  size: number;
  /** Panels use a sheet material, solids a non-wood material, boards and cylinders a species. */
  material?: MaterialRef;
}

export type ViewRequest =
  | { kind: "view"; view: ViewName }
  | { kind: "fit" }
  /** Frame the selection, or the given parts. */
  | { kind: "fitSelection"; ids?: InstId[] }
  /** The active view as a PNG [OUT-21]. */
  | { kind: "capture"; done: (png: Promise<Blob>) => void }
  /** The active view's camera, to save [VIEW-08]. */
  | { kind: "camera"; done: (camera: SavedView["camera"] | undefined) => void }
  /** Put a saved camera in the active view, or in the given one [VIEW-08]. */
  | { kind: "restoreCamera"; camera: SavedView["camera"]; viewport?: number }
  /** Perspective on or off in the active view [VIEW-01]. */
  | { kind: "perspective"; on: boolean }
  /** The active perspective view's viewing distance: a value, or a step closer/farther. */
  | { kind: "distance"; value?: number; step?: -1 | 1 }
  /** Change the section plane of the active view, or of the given one [VIEW-09]. */
  | { kind: "section"; change: SectionChange; viewport?: number };

/** What a section request does [VIEW-09]. */
export type SectionChange =
  /** A cut across X, Y or Z through the middle of the selection, or of the visible model. */
  | { op: "axis"; axis: 0 | 1 | 2 }
  /** Off and on again, keeping the plane (Shift+S). */
  | { op: "toggle" }
  | { op: "flip" }
  | { op: "remove" }
  /** Show the cut-away side as faint edges, or not. */
  | { op: "ghost" }
  /** Cut only the selected parts, or every part again. */
  | { op: "scope" }
  /** Put this plane in the view (a saved view's, or the Section tool's). */
  | { op: "set"; section: SectionPlane };

/** What the active viewport shows, for menus and actions. */
export interface ActiveView {
  /** Which viewport it is. */
  index: number;
  kind: ViewName | "free";
  /** Drawn in perspective (never a standard view). */
  perspective: boolean;
  /** Its perspective viewing distance, in model diameters. */
  distance: number;
  /** Its section plane, if it has one [VIEW-09]. */
  section?: SectionPlane;
}

export function createEmitter<T>() {
  const listeners = new Set<(value: T) => void>();
  return {
    emit(value: T) {
      for (const l of listeners) l(value);
    },
    on(listener: (value: T) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export type Emitter<T> = ReturnType<typeof createEmitter<T>>;

export interface UiState {
  tool: Accessor<ToolId>;
  setTool(tool: ToolId): void;
  create: Accessor<CreateSpec>;
  setCreate(spec: CreateSpec): void;
  dimensionsVisible: Accessor<boolean>;
  setDimensionsVisible(v: boolean): void;
  xray: Accessor<boolean>;
  setXray(v: boolean): void;
  /** Hidden-line display [VIEW-07]; X-ray and hidden lines are exclusive. */
  hiddenLine: Accessor<boolean>;
  setHiddenLine(v: boolean): void;
  /** Explode factor [VIEW-06]: 0 = assembled. Render-only. */
  explode: Accessor<number>;
  setExplode(v: number): void;
  /** Grain-direction arrows on wood parts [GRAIN-01]. */
  grainArrows: Accessor<boolean>;
  setGrainArrows(v: boolean): void;
  jointHighlight: Accessor<boolean>;
  setJointHighlight(v: boolean): void;
  /** What the Shape tool adds [SHAPE-01..03]. */
  shapeType: Accessor<ShapeType>;
  setShapeType(t: ShapeType): void;
  /** The joint type the Joint tool makes [JOIN-01]. */
  jointType: Accessor<JointTypeId>;
  setJointType(t: JointTypeId): void;
  /** Requests to the active viewport (standard views, zoom). */
  viewRequests: Emitter<ViewRequest>;
  /** The active viewport's view, kept by the drawing area. */
  activeView: Accessor<ActiveView | undefined>;
  setActiveView(v: ActiveView | undefined): void;
  /** Text for the status bar while a tool runs [UI-05]. */
  prompt: Accessor<string>;
  setPrompt(text: string): void;
  /** Pointer position in world coordinates, while over a viewport [UI-05]. */
  cursor: Accessor<[number, number, number] | undefined>;
  setCursor(p: [number, number, number] | undefined): void;
  /** What the pointer is over, in a viewport or the tree. */
  hover: Accessor<SelItem | undefined>;
  setHover(item: SelItem | undefined): void;
  /** Parts shown alone; undefined shows everything [VIEW-10]. Not saved, not undoable. */
  isolated: Accessor<ReadonlySet<InstId> | undefined>;
  setIsolated(ids: Iterable<InstId> | undefined): void;
  /** The open pie menu, centered at client coordinates, and the sector pointed to [INPUT-21]. */
  pie: Accessor<PieState | undefined>;
  setPie(state: PieState | undefined): void;
  /** The open context menu, at client coordinates [INPUT-06]. */
  contextMenu: Accessor<ContextMenuState | undefined>;
  openContextMenu(state: ContextMenuState): void;
  closeContextMenu(): void;
  /** Short messages shown as toasts (errors from commands, confirmations). */
  notices: Accessor<Notice[]>;
  notify(text: string, level?: Notice["level"]): void;
  dismiss(id: number): void;
}

export interface PieState {
  x: number;
  y: number;
  sector: number | undefined;
}

export interface ContextMenuState {
  x: number;
  y: number;
  /** What was under the pointer; undefined for empty space. */
  target?: SelItem;
  /**
   * Items of its own instead of the part or empty-space actions (the view cube's menu): its
   * own entries, or registered actions by ID.
   */
  items?: (string | ContextItem)[];
}

/**
 * A context-menu entry that isn't a registered action: a separator, heading or command; a
 * command with `checked` is a toggle, or with `radio` too one of a set of choices.
 */
export type ContextItem =
  | "-"
  | { heading: string }
  | {
      label: string;
      shortcut?: string;
      checked?: boolean;
      radio?: boolean;
      /** Shown greyed out; choosing it does nothing. */
      disabled?: boolean;
      run: () => void;
    };

export interface Notice {
  id: number;
  text: string;
  level: "info" | "error";
}

/** The stock sizes offered for a part kind [SEL-02, SEL-03]. */
export function stockSizes(
  kind: CreatableKind,
  units: Units,
  material?: MaterialRef,
): { label?: string; value: number }[] {
  switch (kind) {
    case "board":
      return boardThicknesses(units).map((value) => ({ value }));
    case "cylinder":
      return cylinderDiameters(units).map((value) => ({ value }));
    case "solid":
      return solidThicknesses(units).map((value) => ({ value }));
    case "panel":
      return [
        ...sheetThicknesses(material?.kind === "sheet" ? material.id : "baltic-birch", units),
      ];
  }
}

export function defaultCreateSpec(kind: CreatableKind, units: Units): CreateSpec {
  const inch = units === "in";
  switch (kind) {
    case "board":
      return { kind, size: inch ? 0.75 : 19 };
    case "panel":
      return {
        kind,
        size: inch
          ? (sheetThicknesses("baltic-birch", "in").find((t) => t.label.startsWith("3/4"))?.value ??
            0.709)
          : 18,
        material: { kind: "sheet", id: "baltic-birch" },
      };
    case "cylinder":
      return { kind, size: inch ? 0.375 : 10 };
    case "solid":
      return { kind, size: inch ? 0.25 : 6, material: { kind: "nonwood", id: "ceramic-tile" } };
  }
}

export function createUiState(units: Units): UiState {
  const [tool, setTool] = createSignal<ToolId>("select");
  const [create, setCreate] = createSignal<CreateSpec>(defaultCreateSpec("board", units));
  const [dimensionsVisible, setDimensionsVisible] = createSignal(true);
  const [xray, setXray] = createSignal(false);
  const [hiddenLine, setHiddenLine] = createSignal(false);
  const [explode, setExplode] = createSignal(0);
  const [grainArrows, setGrainArrows] = createSignal(false);
  const [jointHighlight, setJointHighlight] = createSignal(false);
  const [jointType, setJointType] = createSignal<JointTypeId>("mortiseTenon");
  const [shapeType, setShapeType] = createSignal<ShapeType>("roundover");
  const [prompt, setPrompt] = createSignal("");
  const [notices, setNotices] = createSignal<Notice[]>([]);
  const [hover, setHover] = createSignal<SelItem | undefined>(undefined);
  const [contextMenu, setContextMenu] = createSignal<ContextMenuState | undefined>(undefined);
  const [pie, setPie] = createSignal<PieState | undefined>(undefined);
  const [cursor, setCursor] = createSignal<[number, number, number] | undefined>(undefined);
  const [isolated, setIsolated] = createSignal<ReadonlySet<InstId> | undefined>(undefined);
  const [activeView, setActiveView] = createSignal<ActiveView | undefined>(undefined);
  let nextNotice = 1;
  const dismiss = (id: number) => setNotices((list) => list.filter((n) => n.id !== id));
  return {
    tool,
    setTool: (t) => setTool(t),
    create,
    setCreate: (s) => setCreate(s),
    dimensionsVisible,
    setDimensionsVisible: (v) => setDimensionsVisible(v),
    xray,
    setXray: (v) => {
      setXray(v);
      if (v) setHiddenLine(false);
    },
    hiddenLine,
    setHiddenLine: (v) => {
      setHiddenLine(v);
      if (v) setXray(false);
    },
    explode,
    setExplode: (v) => setExplode(Math.max(0, Math.min(1.5, v))),
    grainArrows,
    setGrainArrows: (v) => setGrainArrows(v),
    jointHighlight,
    setJointHighlight: (v) => setJointHighlight(v),
    jointType,
    setJointType: (t) => setJointType(t),
    shapeType,
    setShapeType: (t) => setShapeType(t),
    viewRequests: createEmitter<ViewRequest>(),
    activeView,
    setActiveView: (v) => setActiveView(() => v),
    prompt,
    setPrompt: (t) => setPrompt(t),
    pie,
    setPie: (s) => setPie(() => s),
    contextMenu,
    openContextMenu: (c) => setContextMenu(() => c),
    closeContextMenu: () => setContextMenu(undefined),
    cursor,
    setCursor: (p) => setCursor(() => p),
    hover,
    setHover: (h) => setHover(() => h),
    isolated,
    setIsolated: (ids) => setIsolated(() => (ids ? new Set(ids) : undefined)),
    notices,
    notify(text, level = "info") {
      const id = nextNotice++;
      setNotices((list) => [...list.slice(-3), { id, text, level }]);
      setTimeout(() => dismiss(id), level === "error" ? 6000 : 3500);
    },
    dismiss,
  };
}
