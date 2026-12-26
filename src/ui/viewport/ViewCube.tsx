/**
 * The view cube in a viewport's corner [VIEW-03]: shows the orientation; a face picks its view.
 * Right click (the menu key, or a pen held still) opens its menu of every view and saved view
 * [VIEW-02, VIEW-08].
 */

import { For } from "solid-js";
import { createPressTracker } from "../../input/pointer.ts";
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

export function ViewCube(props: {
  proj: Projection;
  onPick: (view: StandardView) => void;
  /** Open the cube's menu at a page position. */
  onMenu: (x: number, y: number) => void;
  /** Click-vs-drag threshold by pointer type, for the pen's press and hold. */
  jitter: (pointerType: string) => number;
}) {
  const faces = () => cubeFaces(props.proj);
  const at = ([x, y]: [number, number]) => `${SIZE / 2 + x * HALF},${SIZE / 2 + y * HALF}`;
  // A pen held still opens the menu, as on the canvas [INPUT-14]; its release then isn't a pick.
  let held = false;
  const press = createPressTracker({
    jitter: (t) => props.jitter(t),
    onHold: (x, y) => {
      held = true;
      props.onMenu(x, y);
    },
  });
  const menuAt = (el: Element) => {
    const r = el.getBoundingClientRect();
    props.onMenu(r.left + r.width / 2, r.top + r.height / 2);
  };
  return (
    <svg
      class="view-cube"
      width={SIZE}
      height={SIZE}
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      onContextMenu={(e) => {
        e.preventDefault();
        props.onMenu(e.clientX, e.clientY);
      }}
      onPointerDown={(e) => {
        held = false;
        if (e.button === 0) press.down(e);
      }}
      onPointerMove={(e) => press.move(e)}
      onPointerUp={(e) => press.up(e)}
      onPointerCancel={() => press.cancel()}
    >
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
            onClick={() => {
              if (!held) props.onPick(f.kind);
              held = false;
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                props.onPick(f.kind);
              } else if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
                e.preventDefault();
                menuAt(e.currentTarget);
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
