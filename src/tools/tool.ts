/**
 * The tool interface (design §11.4) [UI-05, SEL-04, SEL-15]. Every viewport tool is a small state
 * machine driven by the tool host: pointer events in canvas pixels, keys, a status-bar prompt,
 * an optional overlay and optional exact entry while it is dragging.
 */

import type { Session } from "../app/session.ts";
import type { ToolId } from "../app/ui.ts";
import type { Highlights } from "../render/highlight.ts";
import type { PartHit, Picker } from "../render/picking.ts";
import type { Renderer, Viewport } from "../render/renderer.ts";
import type { SceneSync } from "../render/sceneSync.ts";
import type { SectionCaps } from "../render/sectionCaps.ts";
import type { SectionVisual } from "../render/sectionVisual.ts";
import type { OverlayComponent } from "../ui/overlay/overlays.tsx";

export interface ToolPointer {
  /** Canvas CSS pixels. */
  x: number;
  y: number;
  vp: Viewport;
  /** The part under the pointer (picked on first use). */
  hit(): PartHit | undefined;
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
  pressure: number;
  pointerType: string;
}

/** The fields of an exact-entry box, e.g. ["L", "W"] for a rectangle [SEL-15]. */
export interface EntrySpec {
  labels: string[];
}

export interface Tool {
  readonly id: ToolId;
  /** Status-bar text [UI-05]; may read signals. */
  prompt(): string;
  cursor?(): string;
  /** Pointer movement with no button pressed (and between drags). */
  onHover?(p: ToolPointer): void;
  /** Left button (pen tip) pressed. */
  onDown?(p: ToolPointer): void;
  /** Movement while pressed, once past the jitter threshold. */
  onDrag?(p: ToolPointer): void;
  /** Left button released; click = it never moved past the threshold. */
  onUp?(p: ToolPointer, click: boolean): void;
  /** Return true when the key was used. Escape comes here first. */
  onKey?(e: KeyboardEvent): boolean;
  /** Abandon what is in progress (Escape, a tool switch, a lost pointer). */
  onCancel?(): void;
  /** While this returns a spec, typing a number opens the exact-entry box. */
  entry?(): EntrySpec | undefined;
  onEntry?(values: number[]): void;
  overlay?: OverlayComponent;
  dispose?(): void;
}

export interface ToolContext {
  session: Session;
  renderer: Renderer;
  scene?: SceneSync;
  picker?: Picker;
  highlights?: Highlights;
  /** The section planes' cut faces [VIEW-09]. */
  caps?: SectionCaps;
  /** The translucent section plane, for previews [VIEW-09]. */
  sectionVisual?: SectionVisual;
}

export type ToolFactory = (ctx: ToolContext) => Tool;
