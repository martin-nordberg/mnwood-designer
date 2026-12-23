/**
 * Automatic dimensions in the standard views (design §13.1) [DIM-01, DIM-02, DIM-04, DIM-10,
 * DIM-13]: extension lines, a dimension line with arrows and the value in the model's format,
 * at a constant text size, stacked so they don't overlap. Hidden in iso and free views.
 */

import { createMemo, For, Show, useContext } from "solid-js";
import { SessionContext } from "../../app/session.ts";
import {
  type AutoDim,
  autoDimensions,
  dimPoints,
  isStandardView,
  stackRows,
} from "../../dims/auto.ts";
import { formatForSettings } from "../../model/format.ts";
import type { StandardViewName } from "../../model/types.ts";
import { type Projection, project, screenDirection } from "../../render/projection.ts";
import { OverlayText } from "./overlays.tsx";

const FIRST_ROW_PX = 18;
const ARROW_PX = 7;

export interface DimGeometry {
  dim: AutoDim;
  a: { x: number; y: number };
  b: { x: number; y: number };
  /** The dimension line's ends. */
  la: { x: number; y: number };
  lb: { x: number; y: number };
  text: { x: number; y: number; angle: number };
}

/** Screen geometry of a dimension in a viewport. */
export function layoutDim(
  proj: Projection,
  dim: AutoDim,
  row: number,
  size: number,
  extra = 0,
): DimGeometry {
  const view = proj.kind as StandardViewName;
  const [pa, pb] = dimPoints(dim, view);
  const a = project(proj, pa.x, pa.y, pa.z);
  const b = project(proj, pb.x, pb.y, pb.z);
  const across: [number, number, number] = [0, 0, 0];
  across[dim.acrossAxis] = dim.side || 1;
  const n = screenDirection(proj, across);
  const off = dim.side === 0 ? extra : FIRST_ROW_PX + row * size * 1.5 + extra;
  const la = { x: a.x + n.x * off, y: a.y + n.y * off };
  const lb = { x: b.x + n.x * off, y: b.y + n.y * off };
  const angle = (Math.atan2(lb.y - la.y, lb.x - la.x) * 180) / Math.PI;
  // Text sits on the outer side of the line; a gap's text sits on the line's upper side.
  const r = (angle * Math.PI) / 180;
  const up =
    Math.cos(r) >= 0 ? { x: Math.sin(r), y: -Math.cos(r) } : { x: -Math.sin(r), y: Math.cos(r) };
  const tn = dim.side === 0 ? up : n;
  return {
    dim,
    a,
    b,
    la,
    lb,
    text: {
      x: (la.x + lb.x) / 2 + tn.x * size * 0.7,
      y: (la.y + lb.y) / 2 + tn.y * size * 0.7,
      angle,
    },
  };
}

function arrow(tip: { x: number; y: number }, from: { x: number; y: number }): string {
  const dx = from.x - tip.x;
  const dy = from.y - tip.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const w = ARROW_PX * 0.35;
  return `M${tip.x},${tip.y} L${tip.x + ux * ARROW_PX - uy * w},${tip.y + uy * ARROW_PX + ux * w} L${tip.x + ux * ARROW_PX + uy * w},${tip.y + uy * ARROW_PX - ux * w} Z`;
}

export function Dimensions(props: { proj: Projection }) {
  const { store, ui } = useContext(SessionContext);
  const view = () =>
    isStandardView(props.proj.kind) ? (props.proj.kind as StandardViewName) : undefined;
  const dims = createMemo(() => {
    const v = view();
    if (!v || !ui.dimensionsVisible()) return [];
    const m = store.model();
    const overrides = m.dimensions.overrides;
    return autoDimensions(m, v, ui.isolated()).filter((d) => !overrides[d.key]?.deleted);
  });
  const rows = createMemo(() => stackRows(dims()));
  const size = () => store.model().settings.dimTextSize;
  const label = (d: AutoDim) =>
    `${d.prefix ?? ""}${formatForSettings(d.value, store.model().settings)}`;
  return (
    <Show when={dims().length}>
      <g class="dimensions">
        <For each={dims()}>
          {(d) => {
            const g = () => layoutDim(props.proj, d, rows().get(d.key) ?? 0, size());
            return (
              <g class={["dim", `dim-${d.kind}`]} data-dim={d.key}>
                <Show when={d.side !== 0}>
                  <line class="dim-ext" x1={g().a.x} y1={g().a.y} x2={g().la.x} y2={g().la.y} />
                  <line class="dim-ext" x1={g().b.x} y1={g().b.y} x2={g().lb.x} y2={g().lb.y} />
                </Show>
                <line class="dim-line" x1={g().la.x} y1={g().la.y} x2={g().lb.x} y2={g().lb.y} />
                <path class="dim-arrow" d={`${arrow(g().la, g().lb)} ${arrow(g().lb, g().la)}`} />
                <OverlayText
                  x={g().text.x}
                  y={g().text.y}
                  angle={g().text.angle}
                  size={size()}
                  class="dim-text"
                >
                  {label(d)}
                </OverlayText>
              </g>
            );
          }}
        </For>
      </g>
    </Show>
  );
}
