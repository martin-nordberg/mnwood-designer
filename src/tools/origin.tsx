/**
 * The Set origin tool [MODEL-02]: click a corner, midpoint or face center (or any point on the
 * plane through the current origin facing the view) to move the UCS origin there. The UCS only
 * translates; coordinates in the status bar and the properties count from it [PROP-02].
 */

import { createSignal } from "solid-js";
import { Vector3 } from "three";
import { setUcsOrigin } from "../commands/modelCommands.ts";
import type { Vec3 } from "../model/types.ts";
import { type Candidates, partCandidates, type SnapResult, snapOnPlane } from "../snapping/snap.ts";
import { SnapMarker } from "../ui/overlay/SnapMarker.tsx";
import { planeFrom, rayOnPlane } from "./createMath.ts";
import { forView } from "./sectionSnap.ts";
import type { Tool, ToolContext, ToolPointer } from "./tool.ts";

export function originTool(ctx: ToolContext): Tool {
  const { store, ui } = ctx.session;
  const [marker, setMarker] = createSignal<(SnapResult & { vp: number }) | undefined>(undefined, {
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
    const plane = planeFrom(new Vector3(...m.ucsOrigin), dir.clone().negate());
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
      step: m.settings.sliderStep,
      keepDepth: true,
    });
  };

  return {
    id: "origin",
    cursor: () => "crosshair",
    prompt: () => "Click a corner, midpoint or face center to put the origin there; Esc leaves",
    onHover(p) {
      const s = pointAt(p);
      setMarker(s && { ...s, vp: p.vp.id });
    },
    onUp(p, click) {
      if (!click) return;
      // A corner or other snapped point keeps its depth; a free point stays on the old plane.
      const s = pointAt(p);
      if (!s) return;
      const r = store.dispatch(setUcsOrigin, {
        origin: s.point.toArray().map((v) => Math.round(v * 1e6) / 1e6 + 0) as Vec3,
      });
      if (!r.ok) ui.notify(r.error, "error");
      else ui.setTool("select");
    },
    onCancel: () => setMarker(undefined),
    overlay: (props) => (
      <>
        {marker()?.vp === props.proj.id ? (
          <SnapMarker
            proj={props.proj}
            kind={marker()?.kind ?? "free"}
            point={marker()?.point ?? { x: 0, y: 0, z: 0 }}
          />
        ) : null}
      </>
    ),
    dispose: () => setMarker(undefined),
  };
}
