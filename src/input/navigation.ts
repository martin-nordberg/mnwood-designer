/**
 * Viewport pointer and keyboard handling [INPUT-01..07, INPUT-11, INPUT-13]. See docs/design.md §11.
 *
 *   middle-drag            pan
 *   Ctrl + middle-drag     zoom about the press point (drag up = zoom out, down = zoom in)
 *   Ctrl+Shift + middle-drag  perspective views: viewing distance (drag up = closer); else zoom
 *   Alt + middle-drag      orbit around the selection, or the whole model
 *   middle during a left drag  pan, or zoom while Ctrl is down (it can change at any time); the
 *                          drag goes on, and never orbits [INPUT-23]
 *   wheel                  zoom toward the cursor
 *   left click             select (a press that moves less than the jitter threshold)
 *   right click            context menu
 *   right drag             pie menu: flick toward a tool and release [INPUT-21]
 *
 * The Wacom Intuos pen sends the same events: tip = left, side switches = middle / right. With
 * pressure on (INPUT-20), a light pen touch makes the zoom and distance drags finer.
 */

import type { Viewport } from "../render/renderer.ts";
import type { ViewKind } from "../render/views.ts";
import { createPressTracker } from "./pointer.ts";

/** What navigation needs from a renderer; picking is optional. */
export interface NavHost<H> {
  canvas: HTMLCanvasElement;
  viewportAt(x: number, y: number): Viewport | undefined;
  pan(vp: Viewport, dx: number, dy: number): void;
  zoom(vp: Viewport, factor: number, anchor: { x: number; y: number }): void;
  orbit(vp: Viewport, yaw: number, pitch: number): void;
  /** Multiply a perspective view's viewing distance; undefined or false for other views. */
  changeDistance?(vp: Viewport, factor: number): boolean;
  setView(vp: Viewport, kind: Exclude<ViewKind, "free">): void;
  zoomToFit(): void;
  renderContinuously(ms: number): void;
  pick?(x: number, y: number): H | undefined;
  setHovered?(hit: H | undefined): void;
  setSelected?(hit: H | undefined): void;
}

export type Gesture = "pan" | "zoom" | "orbit" | "distance";

export interface PointerInfo {
  type: string;
  pressure: number;
  buttons: number;
  x: number;
  y: number;
  gesture: Gesture | undefined;
}

export interface NavigationCallbacks<H> {
  onPointer?(info: PointerInfo): void;
  /** The pointer moved (once per frame); hit is the part under it. No position when it left. */
  onHover?(hit: H | undefined, x?: number, y?: number, e?: PointerEvent): void;
  /** Left button (pen tip) pressed over a viewport. */
  onLeftDown?(x: number, y: number, e: PointerEvent): void;
  /** Movement while pressed, after the jitter threshold (every event, not per frame). */
  onLeftDrag?(x: number, y: number, e: PointerEvent): void;
  /** Left button released; click = it never passed the jitter threshold (and wasn't a hold). */
  onLeftUp?(x: number, y: number, e: PointerEvent, click: boolean): void;
  /** The browser took the pointer away mid-press. */
  onLeftCancel?(): void;
  /** A click (a press that moved less than the jitter threshold), with its position. */
  onSelect?(hit: H | undefined, x: number, y: number, e: PointerEvent): void;
  onContextMenu?(hit: H | undefined, x: number, y: number): void;
  /** A right press dragged past the jitter threshold: the pie opens at the press [INPUT-21]. */
  onPieOpen?(x: number, y: number): void;
  onPieMove?(x: number, y: number): void;
  /** The right button came up: pick what the pie points to. */
  onPieClose?(x: number, y: number): void;
  onActiveViewport?(vp: Viewport): void;
}

export interface NavigationOptions {
  /** Movement (CSS px) below which a press counts as a click [INPUT-13]. */
  jitterPen: number;
  jitterMouse: number;
  /** Live threshold by pointer type; overrides the two numbers (preferences can change). */
  jitter?: (pointerType: string) => number;
  /**
   * How much of a zoom or distance drag counts for this pointer event [INPUT-20]: 1 unless pen
   * pressure is turned on. Live, as preferences change.
   */
  dragScale?: (e: PointerEvent) => number;
  /** Handle the view keys (F, B, L, R, T, U, I, Z) here; off when the app's shortcuts do. */
  viewKeys: boolean;
}

const DEFAULTS: NavigationOptions = { jitterPen: 4, jitterMouse: 2, viewKeys: true };
const ORBIT_RADIANS_PER_PX = 0.008;
const ZOOM_PER_PX = 0.006;
const WHEEL_ZOOM = 0.0015;

const VIEW_KEYS: Record<string, Exclude<ViewKind, "free">> = {
  f: "front",
  b: "back",
  l: "left",
  r: "right",
  t: "top",
  u: "bottom", // underside
  i: "iso",
};

/** Attach navigation to the host's canvas. Returns a function that detaches everything. */
export function attachNavigation<H>(
  host: NavHost<H>,
  callbacks: NavigationCallbacks<H> = {},
  options: Partial<NavigationOptions> = {},
): () => void {
  const opts = { ...DEFAULTS, ...options };
  const canvas = host.canvas;
  canvas.style.touchAction = "none"; // no browser pan/zoom gestures over the canvas

  let gesture:
    | {
        id: number;
        kind: Gesture;
        vp: Viewport;
        lastX: number;
        lastY: number;
        anchor: { x: number; y: number };
      }
    | undefined;
  const local0 = (x: number, y: number) => {
    const r = canvas.getBoundingClientRect();
    return { x: x - r.left, y: y - r.top };
  };
  // A pen tip held still opens the context menu [INPUT-14].
  const presses = createPressTracker({
    jitter: opts.jitter ?? ((type) => (type === "pen" ? opts.jitterPen : opts.jitterMouse)),
    onHold: (cx, cy) => {
      const p = local0(cx, cy);
      callbacks.onContextMenu?.(host.pick?.(p.x, p.y), p.x, p.y);
    },
  });
  // The left press in progress. While one is, the middle button only pans or zooms, in the
  // press's viewport, and the press carries on [INPUT-23]. `last` is its latest event.
  let left: { id: number; vp: Viewport; last: PointerEvent } | undefined;
  // A right press: a drag becomes a pie; otherwise the context menu, once it's released (the
  // browser's contextmenu event comes at the press on Linux, at the release on Windows).
  let right:
    | {
        id: number;
        x: number;
        y: number;
        type: string;
        pie: boolean;
        menu?: { x: number; y: number };
      }
    | undefined;
  let skipMenu = false;
  let pointerInside = false;
  let altUsed = false;
  let active: Viewport | undefined;
  let hoverQueued = false;
  let lastMove: PointerEvent | undefined;

  const local = (e: { clientX: number; clientY: number }) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const report = (e: PointerEvent) => {
    const p = local(e);
    callbacks.onPointer?.({
      type: e.pointerType,
      pressure: e.pressure,
      buttons: e.buttons,
      x: p.x,
      y: p.y,
      gesture: gesture?.kind,
    });
  };

  const setActive = (vp: Viewport | undefined) => {
    if (vp && vp !== active) {
      active = vp;
      callbacks.onActiveViewport?.(vp);
    }
  };

  const anchorAt = (vp: Viewport, clientX: number, clientY: number) => {
    const p = local({ clientX, clientY });
    return {
      x: p.x - vp.rect.x - vp.rect.width / 2,
      y: p.y - vp.rect.y - vp.rect.height / 2,
    };
  };

  const startGesture = (kind: Gesture, vp: Viewport, e: PointerEvent) => {
    gesture = {
      id: e.pointerId,
      kind,
      vp,
      lastX: e.clientX,
      lastY: e.clientY,
      anchor: anchorAt(vp, e.clientX, e.clientY),
    };
    host.renderContinuously(250);
  };

  /** The middle button went down during a left press [INPUT-23]. */
  const startDuringPress = (e: PointerEvent) => {
    if (!left || presses.current()?.held) return;
    presses.drag(); // not a click any more, nor a press-and-hold
    startGesture(e.ctrlKey ? "zoom" : "pan", left.vp, e);
  };

  /** Tell the tool where the pointer is now, after a move or a change of view. */
  const dragLeft = (e: { clientX: number; clientY: number }, from: PointerEvent) => {
    const press = presses.current();
    if (!press?.moved || press.held) return;
    const p = local(e);
    callbacks.onLeftDrag?.(p.x, p.y, from);
  };

  const finishLeft = (e: PointerEvent) => {
    left = undefined;
    const press = presses.up(e);
    if (!press) return;
    const p = local(e);
    const click = !press.moved && !press.held;
    callbacks.onLeftUp?.(p.x, p.y, e, click);
    if (click && (host.setSelected || callbacks.onSelect)) {
      const hit = host.pick?.(p.x, p.y);
      host.setSelected?.(hit);
      callbacks.onSelect?.(hit, p.x, p.y, e);
    }
  };

  const onPointerDown = (e: PointerEvent) => {
    // Some pen drivers send the side switch as a separate mouse, so it gets its own press.
    if (left && e.button === 1) {
      e.preventDefault();
      startDuringPress(e);
      canvas.setPointerCapture(e.pointerId);
      report(e);
      return;
    }
    const p = local(e);
    const vp = host.viewportAt(p.x, p.y);
    if (!vp) return;
    setActive(vp);
    if (e.button === 1) {
      e.preventDefault(); // no autoscroll (Windows) or paste (Linux) [INPUT-07]
      const kind: Gesture = e.altKey
        ? "orbit"
        : e.ctrlKey && e.shiftKey
          ? "distance"
          : e.ctrlKey
            ? "zoom"
            : "pan";
      if (e.altKey) altUsed = true;
      startGesture(kind, vp, e);
      canvas.setPointerCapture(e.pointerId);
    } else if (e.button === 0) {
      left = { id: e.pointerId, vp, last: e };
      presses.down(e);
      canvas.setPointerCapture(e.pointerId);
      callbacks.onLeftDown?.(p.x, p.y, e);
    } else if (e.button === 2 && callbacks.onPieOpen) {
      right = { id: e.pointerId, x: p.x, y: p.y, type: e.pointerType, pie: false };
      skipMenu = false;
      canvas.setPointerCapture(e.pointerId);
    }
    report(e);
  };

  const onPointerMove = (e: PointerEvent) => {
    report(e);
    // While one button is down, others going down or up come as moves, not as pointerdown or
    // pointerup: `buttons` tells.
    if (gesture?.id === e.pointerId && !(e.buttons & 4)) gesture = undefined;
    if (left?.id === e.pointerId) {
      left.last = e;
      if (!(e.buttons & 1)) finishLeft(e);
      else if (!gesture && e.buttons & 4) startDuringPress(e);
    }
    if (gesture) {
      if (left) {
        // Ctrl switches between pan and zoom without lifting the pen [INPUT-23].
        const kind = e.ctrlKey ? "zoom" : "pan";
        if (kind !== gesture.kind) {
          gesture.kind = kind;
          gesture.anchor = anchorAt(gesture.vp, gesture.lastX, gesture.lastY);
        }
      }
      const dx = e.clientX - gesture.lastX;
      const dy = e.clientY - gesture.lastY;
      gesture.lastX = e.clientX;
      gesture.lastY = e.clientY;
      const fine = opts.dragScale?.(e) ?? 1;
      if (gesture.kind === "pan") host.pan(gesture.vp, dx, dy);
      else if (gesture.kind === "distance") {
        // Up moves the eye closer (stronger perspective); an orthographic view zooms instead.
        if (!host.changeDistance?.(gesture.vp, Math.exp(dy * fine * ZOOM_PER_PX)))
          host.zoom(gesture.vp, Math.exp(-dy * fine * ZOOM_PER_PX), gesture.anchor);
      } else if (gesture.kind === "zoom")
        host.zoom(gesture.vp, Math.exp(-dy * fine * ZOOM_PER_PX), gesture.anchor);
      else host.orbit(gesture.vp, -dx * ORBIT_RADIANS_PER_PX, dy * ORBIT_RADIANS_PER_PX);
      host.renderContinuously(250);
      if (left) dragLeft(e, e);
      return;
    }
    if (right && e.pointerId === right.id) {
      const p = local(e);
      const jitter = (opts.jitter ?? ((t) => (t === "pen" ? opts.jitterPen : opts.jitterMouse)))(
        right.type,
      );
      if (!right.pie && Math.hypot(p.x - right.x, p.y - right.y) > Math.max(jitter, 6)) {
        right.pie = true;
        callbacks.onPieOpen?.(right.x, right.y);
      }
      if (right.pie) callbacks.onPieMove?.(p.x, p.y);
      return;
    }
    presses.move(e);
    dragLeft(e, e);
    // Hover pick, at most once per frame; works for a hovering pen (no buttons) [INPUT-11].
    lastMove = e;
    if (!hoverQueued) {
      hoverQueued = true;
      requestAnimationFrame(() => {
        hoverQueued = false;
        if (!lastMove || gesture) return;
        const p = local(lastMove);
        setActive(host.viewportAt(p.x, p.y));
        const hit = host.pick?.(p.x, p.y);
        host.setHovered?.(hit);
        callbacks.onHover?.(hit, p.x, p.y, lastMove);
      });
    }
  };

  const onPointerUp = (e: PointerEvent) => {
    if (right && e.button === 2 && e.pointerId === right.id) {
      const r = right;
      right = undefined;
      const p = local(e);
      if (r.pie) {
        callbacks.onPieClose?.(p.x, p.y);
        skipMenu = true; // Windows sends contextmenu after this
      } else if (r.menu) {
        skipMenu = true;
        callbacks.onContextMenu?.(host.pick?.(r.menu.x, r.menu.y), r.menu.x, r.menu.y);
      }
    } else {
      // The pointer's last button is up, so everything it was doing ends.
      if (gesture?.id === e.pointerId) gesture = undefined;
      if (left?.id === e.pointerId) finishLeft(e);
    }
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    report(e);
  };

  const onPointerCancel = () => {
    if (right?.pie) callbacks.onPieClose?.(Number.NaN, Number.NaN);
    right = undefined;
    gesture = undefined;
    left = undefined;
    if (presses.current()) callbacks.onLeftCancel?.();
    presses.cancel();
  };

  const onWheel = (e: WheelEvent) => {
    const p = local(e);
    const vp = host.viewportAt(p.x, p.y);
    if (!vp) return;
    e.preventDefault();
    setActive(vp);
    const anchor = anchorAt(vp, e.clientX, e.clientY);
    host.zoom(vp, Math.exp(e.deltaY * WHEEL_ZOOM), anchor); // scroll down = zoom out [INPUT-05]
    if (left) dragLeft(e, left.last);
  };

  const onContextMenu = (e: MouseEvent) => {
    e.preventDefault(); // our own menu instead of the browser's [INPUT-06, INPUT-07]
    const p = local(e);
    // Mid-press (Linux): wait for the release, which may turn out to be a pie.
    if (right) {
      if (!right.pie) right.menu = p;
      return;
    }
    if (skipMenu) {
      skipMenu = false;
      return;
    }
    callbacks.onContextMenu?.(host.pick?.(p.x, p.y), p.x, p.y);
  };

  // Middle-button defaults are tied to mousedown/auxclick, not only pointer events.
  const onMouseDown = (e: MouseEvent) => {
    if (e.button === 1) e.preventDefault();
  };
  const onAuxClick = (e: MouseEvent) => {
    if (e.button === 1) e.preventDefault();
  };

  // On Windows, releasing Alt focuses the browser's menu; stop that for Alt used in navigation.
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Alt" && (pointerInside || gesture)) {
      e.preventDefault();
      return;
    }
    if (!opts.viewKeys || !pointerInside || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const key = e.key.toLowerCase();
    const view = VIEW_KEYS[key];
    if (view && active) {
      host.setView(active, view);
      e.preventDefault();
    } else if (key === "z") {
      host.zoomToFit();
      e.preventDefault();
    }
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (e.key === "Alt" && (altUsed || pointerInside)) {
      e.preventDefault();
      altUsed = false;
    }
  };

  const onEnter = () => {
    pointerInside = true;
  };
  const onLeave = () => {
    pointerInside = false;
    if (!gesture) {
      host.setHovered?.(undefined);
      callbacks.onHover?.(undefined);
    }
  };

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerCancel);
  canvas.addEventListener("pointerenter", onEnter);
  canvas.addEventListener("pointerleave", onLeave);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("contextmenu", onContextMenu);
  canvas.addEventListener("mousedown", onMouseDown);
  canvas.addEventListener("auxclick", onAuxClick);
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);

  return () => {
    canvas.removeEventListener("pointerdown", onPointerDown);
    canvas.removeEventListener("pointermove", onPointerMove);
    canvas.removeEventListener("pointerup", onPointerUp);
    canvas.removeEventListener("pointercancel", onPointerCancel);
    canvas.removeEventListener("pointerenter", onEnter);
    canvas.removeEventListener("pointerleave", onLeave);
    canvas.removeEventListener("wheel", onWheel);
    canvas.removeEventListener("contextmenu", onContextMenu);
    canvas.removeEventListener("mousedown", onMouseDown);
    canvas.removeEventListener("auxclick", onAuxClick);
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
  };
}
