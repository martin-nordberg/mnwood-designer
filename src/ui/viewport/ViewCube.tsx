/** The view cube in a viewport's corner [VIEW-03]: shows the orientation; a face picks its view. */

import { For } from "solid-js";
import type { Projection } from "../../render/projection.ts";
import { cubeFaces } from "../../render/viewCube.ts";
import type { StandardView } from "../../render/views.ts";

const LABELS: Record<StandardView, string> = {
  front: "Front",
  back: "Back",
  left: "Left",
  right: "Right",
  top: "Top",
  bottom: "Bottom",
};

const SIZE = 76;
const HALF = 21;

export function ViewCube(props: { proj: Projection; onPick: (view: StandardView) => void }) {
  const faces = () => cubeFaces(props.proj);
  const at = ([x, y]: [number, number]) => `${SIZE / 2 + x * HALF},${SIZE / 2 + y * HALF}`;
  return (
    <svg class="view-cube" width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`}>
      <title>View cube</title>
      <For each={faces()}>
        {(f) => (
          // biome-ignore lint/a11y/useSemanticElements: an SVG face can't be a <button>
          <g
            class={["view-cube-face", { current: f.kind === props.proj.kind }]}
            role="button"
            tabindex="0"
            aria-label={`${LABELS[f.kind]} view`}
            data-face={f.kind}
            onClick={() => props.onPick(f.kind)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                props.onPick(f.kind);
              }
            }}
          >
            <polygon
              points={f.points.map(at).join(" ")}
              style={{ "fill-opacity": String(0.55 + 0.35 * f.facing) }}
            />
            <text
              x={SIZE / 2 + f.center[0] * HALF}
              y={SIZE / 2 + f.center[1] * HALF + 3.5}
              text-anchor="middle"
              style={{ opacity: String(Math.max(0, (f.facing - 0.3) / 0.5)) }}
            >
              {LABELS[f.kind]}
            </text>
          </g>
        )}
      </For>
    </svg>
  );
}
