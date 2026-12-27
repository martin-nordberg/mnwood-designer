/**
 * The Measure tool [DIM-14]: click a point, then another; the distance between them shows in the
 * view, with ΔX, ΔY and ΔZ in the prompt, until the next measurement or Esc. Points snap to
 * corners, midpoints and face centers (Shift for a free point); a snapped point keeps its depth,
 * so a measurement between two corners is the true 3-D distance. Nothing in the model changes.
 */

import { createSignal, Show } from "solid-js";
import { Vector3 } from "three";
import { describeMeasurement, type Measurement } from "../dims/measure.ts";
import { formatForSettings } from "../model/format.ts";
import { project } from "../render/projection.ts";
import { type Candidates, partCandidates, type SnapResult, snapOnPlane } from "../snapping/snap.ts";
import { OverlayText } from "../ui/overlay/overlays.tsx";
import { SnapMarker } from "../ui/overlay/SnapMarker.tsx";
import { planeFrom, rayOnPlane } from "./createMath.ts";
import { forView } from "./sectionSnap.ts";
import type { Tool, ToolContext, ToolPointer } from "./tool.ts";

export function measureTool(ctx: ToolContext): Tool {
  const { store, ui } = ctx.session;
  const [marker, setMarker] = createSignal<(SnapResult & { vp: number }) | undefined>(undefined, {
    ownedWrite: true,
  });
  const [start, setStart] = createSignal<Vector3 | undefined>(undefined, { ownedWrite: true });
  const [result, setResult] = createSignal<Measurement | undefined>(undefined, {
    ownedWrite: true,
  });
  let cache: { model: unknown; c: Candidates } | undefined;

  const pointAt = (p: ToolPointer): SnapResult | undefined => {
    const m = store.current();
    if (cache?.model !== m) {
      const iso = ui.isolated();
      const shown = Object.values(m.instances).filter((i) => i.visible && (!iso || iso.has(i.id)));
      cache = {
        model: m,
        c: partCandidates(
          m,
          shown.map((i) => i.id),
        ),
      };
    }
    const dir = ctx.renderer.basisOf(p.vp).dir;
    // The plane facing the view through the first point (or the origin).
    const through = start() ?? new Vector3(...m.ucsOrigin);
    const plane = planeFrom(through, dir.clone().negate());
    const at = rayOnPlane(
      plane,
      ctx.renderer.worldAt(p.vp, p.x, p.y),
      ctx.renderer.rayDir(p.vp, p.x, p.y),
    );
    if (!at) return undefined;
    if (p.shift) return { point: at, kind: "free", guides: [] };
    return snapOnPlane({
      raw: at,
      plane,
      pointer: { x: p.x, y: p.y },
      toScreen: (v) => ctx.renderer.toScreen(p.vp, v),
      candidates: forView(ctx, p.vp, cache.c),
      unitsPerPx: ctx.renderer.frameOf(p.vp).unitsPerPx,
      step: 0,
      keepDepth: true,
    });
  };

  const fmt = (v: number) => formatForSettings(v, store.current().settings);
  /** The measurement shown: the finished one, or the live one from the first point. */
  const shown = (): Measurement | undefined => {
    const s = start();
    const mk = marker();
    if (s && mk) return { a: s, b: new Vector3(mk.point.x, mk.point.y, mk.point.z) };
    return result();
  };

  return {
    id: "measure",
    cursor: () => "crosshair",
    prompt: () => {
      const m = shown();
      if (!m && start()) return "Click the second point (Shift: anywhere); Esc starts over";
      if (!m) return "Click the first point (Shift: anywhere); Esc leaves";
      const d = describeMeasurement(m, fmt);
      return `${d.distance} (${d.parts})${start() ? "; click the second point" : "; click to measure again"}`;
    },
    onHover(p) {
      const s = pointAt(p);
      setMarker(s && { ...s, vp: p.vp.id });
    },
    onUp(p, click) {
      if (!click) return;
      const s = pointAt(p);
      if (!s) return;
      const pt = new Vector3(s.point.x, s.point.y, s.point.z);
      const a = start();
      if (a) {
        setResult({ a, b: pt });
        setStart(undefined);
      } else {
        setResult(undefined);
        setStart(pt);
      }
    },
    onKey(e) {
      if (e.key === "Escape" && (start() || result())) {
        setStart(undefined);
        setResult(undefined);
        return true;
      }
      return false;
    },
    onCancel: () => setMarker(undefined),
    overlay: (props) => {
      const ends = () => {
        const m = shown();
        if (!m) return undefined;
        const a = project(props.proj, m.a.x, m.a.y, m.a.z);
        const b = project(props.proj, m.b.x, m.b.y, m.b.z);
        return { a, b, text: describeMeasurement(m, fmt).distance };
      };
      const angle = () => {
        const e = ends();
        return e ? (Math.atan2(e.b.y - e.a.y, e.b.x - e.a.x) * 180) / Math.PI : 0;
      };
      return (
        <>
          <Show when={ends()}>
            {(e) => (
              <g class="measure" data-measure={e().text}>
                <line class="measure-line" x1={e().a.x} y1={e().a.y} x2={e().b.x} y2={e().b.y} />
                <circle class="measure-end" cx={e().a.x} cy={e().a.y} r="3" />
                <circle class="measure-end" cx={e().b.x} cy={e().b.y} r="3" />
                <OverlayText
                  x={(e().a.x + e().b.x) / 2}
                  y={(e().a.y + e().b.y) / 2 - 10}
                  angle={angle()}
                  size={store.model().settings.dimTextSize}
                  class="measure-text"
                >
                  {e().text}
                </OverlayText>
              </g>
            )}
          </Show>
          {marker()?.vp === props.proj.id ? (
            <SnapMarker
              proj={props.proj}
              kind={marker()?.kind ?? "free"}
              point={marker()?.point ?? { x: 0, y: 0, z: 0 }}
            />
          ) : null}
        </>
      );
    },
    dispose: () => {
      setMarker(undefined);
      setStart(undefined);
      setResult(undefined);
    },
  };
}
