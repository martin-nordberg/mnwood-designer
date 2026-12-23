/** Snap feedback [SEL-16]: a marker whose shape says what was snapped to, and dashed guides. */

import { For, Show } from "solid-js";
import { type Projection, project } from "../../render/projection.ts";
import type { Guide, SnapKind } from "../../snapping/snap.ts";

export function SnapGuides(props: { proj: Projection; guides: readonly Guide[] }) {
  return (
    <For each={props.guides}>
      {(g) => {
        const a = () => project(props.proj, g.from.x, g.from.y, g.from.z);
        const b = () => project(props.proj, g.to.x, g.to.y, g.to.z);
        return <line class="snap-guide" x1={a().x} y1={a().y} x2={b().x} y2={b().y} />;
      }}
    </For>
  );
}

export function SnapMarker(props: {
  proj: Projection;
  kind: SnapKind;
  point: { x: number; y: number; z: number };
}) {
  const p = () => project(props.proj, props.point.x, props.point.y, props.point.z);
  return (
    <g class={["snap-marker", props.kind]} data-snap={props.kind}>
      <Show when={props.kind === "vertex"}>
        <rect x={p().x - 5} y={p().y - 5} width="10" height="10" />
      </Show>
      <Show when={props.kind === "midpoint"}>
        <polygon
          points={`${p().x},${p().y - 6} ${p().x + 6},${p().y + 5} ${p().x - 6},${p().y + 5}`}
        />
      </Show>
      <Show when={props.kind === "faceCenter" || props.kind === "origin"}>
        <circle cx={p().x} cy={p().y} r="5" />
      </Show>
      <Show when={props.kind === "edge"}>
        <path
          d={`M${p().x - 5},${p().y - 5}L${p().x + 5},${p().y + 5}M${p().x + 5},${p().y - 5}L${p().x - 5},${p().y + 5}`}
        />
      </Show>
      <Show
        when={props.kind === "alignment" || props.kind === "increment" || props.kind === "free"}
      >
        <circle cx={p().x} cy={p().y} r="2.5" />
      </Show>
    </g>
  );
}
