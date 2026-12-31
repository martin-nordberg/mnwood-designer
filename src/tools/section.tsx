/**
 * The Section tool [VIEW-09] (design §10.8): place the active view's section plane by picking a
 * face, then adjust it —
 *
 * - hover over a face (the pen needn't touch): the plane previews on it, the arrow on the side
 *   that will be cut away; tap places it, nothing of that part cut yet;
 * - drag the arrow along the plane's normal, snapping to faces parallel to it and to parts'
 *   mid-planes (Shift: free; light pen pressure: finer) [INPUT-20];
 * - type an offset (from the picked face, deeper into the part) [MEAS];
 * - tap the arrow to flip which side goes; Shift + tap a face to move the plane there (a plain
 *   tap leaves a placed plane alone, so a near miss of the arrow doesn't move it);
 * - Enter, Esc or another tool ends it, and the cut stays.
 */

import { createSignal, Show } from "solid-js";
import { Vector3 } from "three";
import { pressureScale } from "../input/pie.ts";
import { explodeOffsets } from "../model/explode.ts";
import { worldBox } from "../model/transforms.ts";
import type { InstId, Model, SectionPlane } from "../model/types.ts";
import type { PartHit } from "../render/picking.ts";
import { project, snapshot } from "../render/projection.ts";
import type { Viewport } from "../render/renderer.ts";
import {
  atOffset,
  flipSection,
  moveAlong,
  type Offsets,
  onFace,
  snapStops,
} from "../render/section.ts";
import { SNAP_PX } from "../snapping/snap.ts";
import type { P2 } from "./boxSelect.ts";
import type { Tool, ToolContext, ToolPointer } from "./tool.ts";

/** The arrow's length on screen, and how near counts as on it (CSS px). */
export const ARROW_PX = 56;
const GRAB_PX = 9;

interface Arrow {
  vp: number;
  base: P2;
  tip: P2;
  /** Screen pixels per world unit along the arrow. */
  pxPerUnit: number;
  /** Unit screen direction of the arrow (straight up or down when it's seen end-on). */
  unit: P2;
}

interface Drag {
  start: SectionPlane;
  /** The pointer's last position, in the world: the view can pan and zoom meanwhile [INPUT-23]. */
  last: Vector3;
  /** The path along the arrow so far, in world units, scaled by pressure. */
  along: number;
  moved: boolean;
}

/**
 * The plane a face under the pointer gives: on a named face, following it, arrow outward;
 * otherwise through the point, facing the viewer, fixed.
 */
export function planeAtHit(
  model: Model,
  hit: PartHit,
  offsets?: Offsets,
): Pick<SectionPlane, "normal" | "point" | "ref"> | undefined {
  if (hit.face) return onFace(model, hit.instId, hit.face, offsets);
  const n = hit.normal;
  return { normal: [n.x, n.y, n.z], point: [hit.point.x, hit.point.y, hit.point.z] };
}

/** A new plane, on, with the options of the one it replaces. */
export function newSection(
  plane: Pick<SectionPlane, "normal" | "point" | "ref">,
  old: SectionPlane | undefined,
): SectionPlane {
  return {
    ...plane,
    on: true,
    ghost: old?.ghost ?? false,
    ...(old?.scope ? { scope: old.scope } : {}),
  };
}

/** Distance from a point to a segment, in px. */
function toSegment(p: P2, a: P2, b: P2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function sectionTool(ctx: ToolContext): Tool {
  const { store, ui, prefs } = ctx.session;
  const [arrowHover, setArrowHover] = createSignal(false, { ownedWrite: true });
  const [dragging, setDragging] = createSignal(false, { ownedWrite: true });
  /** Bumped when the plane changes, so the overlay redraws the arrow. */
  const [version, setVersion] = createSignal(0, { ownedWrite: true });
  let drag: Drag | undefined;
  /** The viewport whose preview is showing. */
  let previewIn: number | undefined;

  const viewports = () => ctx.renderer.getViewports();
  /** The viewport the tool works on: the active one. */
  const target = (): Viewport | undefined => {
    const i = ui.activeView()?.index ?? 0;
    return viewports()[i];
  };
  const offsets = (): Offsets => {
    const k = ui.explode();
    return k > 0 ? explodeOffsets(store.current(), k) : undefined;
  };

  const setSection = (vp: Viewport, s: SectionPlane | undefined) => {
    if (s)
      ui.viewRequests.emit({ kind: "section", change: { op: "set", section: s }, viewport: vp.id });
    else ui.viewRequests.emit({ kind: "section", change: { op: "remove" }, viewport: vp.id });
    setVersion((v) => v + 1);
  };

  /** The plane a face under the pointer gives: on a named face, following it; else fixed. */
  const planeAt = (hit: PartHit) => planeAtHit(store.current(), hit, offsets());

  /** A new plane in `vp`, keeping the options of the one it replaces. */
  const place = (vp: Viewport, plane: Pick<SectionPlane, "normal" | "point" | "ref">) =>
    setSection(vp, newSection(plane, vp.section));

  const partBounds = (id: InstId) => {
    const b = worldBox(store.current(), id);
    const o = offsets()?.get(id);
    return o ? b.translate(new Vector3(...o)) : b;
  };

  /** Preview where a tap would put the plane: on the face, or (Shift) through the point. */
  const preview = (p: ToolPointer | undefined) => {
    const hit = p?.hit();
    const s = p?.vp.section;
    const plane =
      hit && (s && p?.shift ? { normal: s.normal, point: hit.point.toArray() } : planeAt(hit));
    if (previewIn !== undefined && previewIn !== p?.vp.id)
      ctx.sectionVisual?.show(previewIn, undefined);
    if (!p || !hit || !plane) {
      if (previewIn !== undefined) ctx.sectionVisual?.show(previewIn, undefined);
      previewIn = undefined;
      return;
    }
    previewIn = p.vp.id;
    ctx.sectionVisual?.show(p.vp.id, {
      normal: plane.normal,
      point: plane.point as [number, number, number],
      bounds: partBounds(hit.instId),
    });
  };

  /** The arrow of the target view's plane, in that viewport's pixels. */
  const arrow = (): Arrow | undefined => {
    version();
    const vp = target();
    const s = vp?.section;
    if (!vp || !s) return undefined;
    const proj = snapshot(ctx.renderer, vp);
    const base = project(proj, ...s.point);
    const upp = ctx.renderer.frameOf(vp).unitsPerPx;
    const len = 10 * upp;
    const far = project(
      proj,
      s.point[0] + s.normal[0] * len,
      s.point[1] + s.normal[1] * len,
      s.point[2] + s.normal[2] * len,
    );
    const dx = far.x - base.x;
    const dy = far.y - base.y;
    const px = Math.hypot(dx, dy);
    let unit: P2;
    let pxPerUnit: number;
    if (px < 10 * 0.35) {
      // Seen end-on: up when it points toward the viewer, down when away; a drag along it moves
      // the plane at the screen's scale.
      const d = ctx.renderer.basisOf(vp).dir;
      const toward = s.normal[0] * d.x + s.normal[1] * d.y + s.normal[2] * d.z < 0;
      unit = { x: 0, y: toward ? -1 : 1 };
      pxPerUnit = 1 / upp;
    } else {
      unit = { x: dx / px, y: dy / px };
      pxPerUnit = px / len;
    }
    return {
      vp: vp.id,
      base,
      tip: { x: base.x + unit.x * ARROW_PX, y: base.y + unit.y * ARROW_PX },
      pxPerUnit,
      unit,
    };
  };

  const onArrow = (p: ToolPointer): boolean => {
    const a = arrow();
    if (!a || a.vp !== p.vp.id) return false;
    const local = { x: p.x - p.vp.rect.x, y: p.y - p.vp.rect.y };
    return toSegment(local, a.base, a.tip) <= GRAB_PX;
  };

  /** Snap a drag distance (world units along the arrow) to the parts' parallel faces. */
  const snapped = (s: SectionPlane, t: number, pxPerUnit: number): number => {
    const m = store.current();
    const iso = ui.isolated();
    const ids = Object.values(m.instances)
      .filter((i) => i.visible && (!iso || iso.has(i.id)))
      .map((i) => i.id);
    let best = t;
    let bestPx = SNAP_PX;
    for (const stop of snapStops(m, s, ids, offsets())) {
      const px = Math.abs(stop - t) * Math.abs(pxPerUnit);
      if (px < bestPx) {
        bestPx = px;
        best = stop;
      }
    }
    return best;
  };

  const hasPlane = () => {
    version();
    return target()?.section !== undefined;
  };

  return {
    id: "section",
    cursor: () => (arrowHover() || dragging() ? "grab" : "crosshair"),
    prompt: () =>
      hasPlane()
        ? "Drag the arrow or type an offset; tap the arrow to flip; Shift + tap a face to move the plane there; Enter or Esc ends"
        : "Pick a face to cut along, or choose a direction from the view cube's menu; Esc leaves",
    onHover(p) {
      const on = hasPlane() && onArrow(p);
      setArrowHover(on);
      // With a plane placed, only Shift (to move it) previews.
      preview(on || (p.vp.section && !p.shift) ? undefined : p);
    },
    onDown(p) {
      const vp = target();
      const s = vp?.section;
      if (!vp || !s || !onArrow(p)) return;
      drag = {
        start: s,
        last: ctx.renderer.worldAt(vp, p.x, p.y),
        along: 0,
        moved: false,
      };
      setDragging(true);
      preview(undefined);
    },
    onDrag(p) {
      const vp = target();
      const a = arrow();
      if (!drag || !vp || !a) return;
      const at = ctx.renderer.worldAt(vp, p.x, p.y);
      const path = at.clone().sub(drag.last);
      const { right, up } = ctx.renderer.basisOf(vp);
      const upp = ctx.renderer.frameOf(vp).unitsPerPx;
      const px = (path.dot(right) * a.unit.x - path.dot(up) * a.unit.y) / upp;
      const k =
        p.pointerType === "pen" && prefs.current().pressureFine ? pressureScale(p.pressure) : 1;
      drag.along += (px * k) / a.pxPerUnit;
      drag.last = at;
      drag.moved = true;
      const raw = drag.along;
      const t = p.shift ? raw : snapped(drag.start, raw, a.pxPerUnit);
      setSection(vp, moveAlong(store.current(), drag.start, t, offsets()));
    },
    onUp(p, click) {
      const vp = target();
      if (drag) {
        const d = drag;
        drag = undefined;
        setDragging(false);
        // A tap on the arrow flips which side goes.
        if (click && !d.moved && vp?.section) setSection(vp, flipSection(vp.section));
        return;
      }
      if (!click) return;
      const hit = p.hit();
      if (!hit) return;
      const s = p.vp.section;
      if (p.shift && s) {
        // Through the tapped point, same direction; it follows that face if it's parallel.
        const plane = planeAt(hit);
        const parallel =
          plane?.ref &&
          Math.abs(
            Math.abs(
              plane.normal[0] * s.normal[0] +
                plane.normal[1] * s.normal[1] +
                plane.normal[2] * s.normal[2],
            ) - 1,
          ) < 1e-6;
        const { ref: _, detached: __, ...rest } = s;
        setSection(p.vp, {
          ...rest,
          point: [hit.point.x, hit.point.y, hit.point.z],
          ...(parallel && plane?.ref ? { point: plane.point, ref: plane.ref } : {}),
        });
        return;
      }
      if (s) return;
      const plane = planeAt(hit);
      if (plane) place(p.vp, plane);
      preview(undefined);
    },
    onKey(e) {
      if (e.key === "Enter" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        ui.setTool("select");
        return true;
      }
      return false;
    },
    onCancel() {
      drag = undefined;
      setDragging(false);
      preview(undefined);
    },
    entry: () => (hasPlane() ? { labels: ["Offset"] } : undefined),
    onEntry(values) {
      const vp = target();
      const v = values[0];
      if (!vp?.section || v === undefined) return;
      setSection(vp, atOffset(store.current(), vp.section, v, offsets()));
    },
    overlay: (props) => (
      <Show when={arrow()?.vp === props.proj.id ? arrow() : undefined}>
        {(a) => (
          <g
            class={["handle", "section-arrow", { hovered: arrowHover(), active: dragging() }]}
            data-handle="section"
          >
            <line x1={a().base.x} y1={a().base.y} x2={a().tip.x} y2={a().tip.y} />
            <circle cx={a().base.x} cy={a().base.y} r="4" />
            <polygon points={arrowHead(a().tip, a().unit)} />
          </g>
        )}
      </Show>
    ),
    dispose: () => {
      drag = undefined;
      preview(undefined);
    },
  };
}

function arrowHead(tip: P2, u: P2): string {
  const back = { x: tip.x - u.x * 10, y: tip.y - u.y * 10 };
  const n = { x: -u.y * 5, y: u.x * 5 };
  return `${tip.x},${tip.y} ${back.x + n.x},${back.y + n.y} ${back.x - n.x},${back.y - n.y}`;
}
