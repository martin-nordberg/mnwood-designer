/** The UCS origin marker [MODEL-02]: short X/Y/Z arrows at the origin, drawn in every view. */

import { For, Show, useContext } from "solid-js";
import { SessionContext } from "../../app/session.ts";
import { type Projection, project, screenDirection } from "../../render/projection.ts";
import { OverlayText } from "./overlays.tsx";

const AXES = [
  { name: "X", d: [1, 0, 0] as [number, number, number], color: "#e06c6c" },
  { name: "Y", d: [0, 1, 0] as [number, number, number], color: "#7cc47c" },
  { name: "Z", d: [0, 0, 1] as [number, number, number], color: "#6fa8dc" },
];
const LENGTH = 28;

export function OriginMarker(props: { proj: Projection }) {
  const { store } = useContext(SessionContext);
  const o = () => {
    const [x, y, z] = store.model().ucsOrigin;
    return project(props.proj, x, y, z);
  };
  const inside = () =>
    o().x >= -LENGTH &&
    o().y >= -LENGTH &&
    o().x <= props.proj.rect.width + LENGTH &&
    o().y <= props.proj.rect.height + LENGTH;
  return (
    <Show when={inside()}>
      <g class="origin-marker" data-origin={`${Math.round(o().x)},${Math.round(o().y)}`}>
        <For each={AXES}>
          {(a) => {
            const d = () => screenDirection(props.proj, a.d);
            return (
              <Show when={d().x !== 0 || d().y !== 0}>
                <line
                  x1={o().x}
                  y1={o().y}
                  x2={o().x + d().x * LENGTH}
                  y2={o().y + d().y * LENGTH}
                  stroke={a.color}
                  stroke-width="2"
                />
                <OverlayText
                  x={o().x + d().x * (LENGTH + 8)}
                  y={o().y + d().y * (LENGTH + 8)}
                  size={11}
                  class="origin-label"
                >
                  {a.name}
                </OverlayText>
              </Show>
            );
          }}
        </For>
        <circle cx={o().x} cy={o().y} r="3" class="origin-dot" />
      </g>
    </Show>
  );
}
