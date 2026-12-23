/**
 * Grain-direction arrows [GRAIN-01]: on each visible wood part, a double-headed arrow through
 * its center along the grain (L or W), drawn in every view; a grain pointing at the viewer shows
 * as a ringed dot. Shown with View ▸ Grain arrows (G), and always for the selected parts.
 */

import { createMemo, For, Show, useContext } from "solid-js";
import { Vector3 } from "three";
import { SessionContext } from "../../app/session.ts";
import { materialInfo } from "../../data/index.ts";
import { explodeOffsets } from "../../model/explode.ts";
import { bodySize, worldMatrix } from "../../model/transforms.ts";
import type { InstId } from "../../model/types.ts";
import { type Projection, project } from "../../render/projection.ts";

const HEAD = 6;

interface GrainMark {
  id: InstId;
  center: Vector3;
  /** Half the arrow, along the grain, in world units. */
  half: Vector3;
}

export function GrainArrows(props: { proj: Projection }) {
  const { store, ui, selection } = useContext(SessionContext);
  const marks = createMemo((): GrainMark[] => {
    const m = store.model();
    const all = ui.grainArrows();
    const selected = new Set(selection.instances());
    const iso = ui.isolated();
    // Arrows follow their parts in the exploded view [VIEW-06].
    const offsets = ui.explode() > 0 ? explodeOffsets(m, ui.explode()) : undefined;
    const out: GrainMark[] = [];
    for (const inst of Object.values(m.instances)) {
      if (!inst.visible || (iso && !iso.has(inst.id))) continue;
      if (!all && !selected.has(inst.id)) continue;
      const def = m.definitions[inst.defId];
      if (!def || def.grain === "none" || !materialInfo(def.material).hasGrain) continue;
      const mat = worldMatrix(m, inst.id);
      const [l, w, t] = bodySize(def);
      const center = new Vector3(l / 2, w / 2, t / 2).applyMatrix4(mat);
      const off = offsets?.get(inst.id);
      if (off) center.add(new Vector3(...off));
      const axis = def.grain === "L" ? 0 : 1;
      const size = axis === 0 ? l : w;
      const dir = new Vector3().setFromMatrixColumn(mat, axis).normalize();
      out.push({ id: inst.id, center, half: dir.multiplyScalar(Math.min(size * 0.35, size / 2)) });
    }
    return out;
  });
  return (
    <g class="grain-arrows">
      <For each={marks()}>
        {(g) => {
          const pts = () => {
            const c = project(props.proj, g.center.x, g.center.y, g.center.z);
            const a = g.center.clone().sub(g.half);
            const b = g.center.clone().add(g.half);
            return {
              c,
              a: project(props.proj, a.x, a.y, a.z),
              b: project(props.proj, b.x, b.y, b.z),
            };
          };
          const len = () => Math.hypot(pts().b.x - pts().a.x, pts().b.y - pts().a.y);
          const head = (tip: { x: number; y: number }, from: { x: number; y: number }) => {
            const ux = (from.x - tip.x) / len();
            const uy = (from.y - tip.y) / len();
            const w = HEAD * 0.5;
            return `M${tip.x + ux * HEAD - uy * w},${tip.y + uy * HEAD + ux * w} L${tip.x},${tip.y} L${tip.x + ux * HEAD + uy * w},${tip.y + uy * HEAD - ux * w}`;
          };
          return (
            <g class="grain-arrow" data-grain={g.id}>
              <Show
                when={len() > HEAD * 3}
                fallback={
                  <>
                    <circle class="grain-ring" cx={pts().c.x} cy={pts().c.y} r="5" />
                    <circle class="grain-dot" cx={pts().c.x} cy={pts().c.y} r="1.5" />
                  </>
                }
              >
                <line x1={pts().a.x} y1={pts().a.y} x2={pts().b.x} y2={pts().b.y} />
                <path d={`${head(pts().a, pts().b)} ${head(pts().b, pts().a)}`} />
              </Show>
            </g>
          );
        }}
      </For>
    </g>
  );
}
