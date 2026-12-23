/**
 * The SVG overlay framework (design §10.6): one <svg> per viewport above the canvas. Features
 * register overlay components; each is rendered in every viewport with that viewport's projection,
 * which updates once per frame while the camera moves. Text keeps a constant pixel size [DIM-04].
 */

import type { JSX } from "@solidjs/web";
import { type Accessor, createSignal, For } from "solid-js";
import type { Projection } from "../../render/projection.ts";
import { readableAngle } from "../../render/projection.ts";

export type OverlayComponent = (props: { proj: Projection }) => JSX.Element;

interface Registered {
  id: string;
  order: number;
  component: OverlayComponent;
}

const [registered, setRegistered] = createSignal<Registered[]>([], { ownedWrite: true });

/** Add an overlay to every viewport; returns a function that removes it. Lower order draws first. */
export function registerOverlay(id: string, component: OverlayComponent, order = 0): () => void {
  setRegistered((list) =>
    [...list.filter((r) => r.id !== id), { id, order, component }].sort(
      (a, b) => a.order - b.order,
    ),
  );
  return () => setRegistered((list) => list.filter((r) => r.id !== id));
}

export const overlays: Accessor<Registered[]> = registered;

/** The overlay layer of one viewport. */
export function ViewportOverlay(props: { proj: Projection }) {
  return (
    <svg
      class="viewport-overlay"
      width={props.proj.rect.width}
      height={props.proj.rect.height}
      viewBox={`0 0 ${props.proj.rect.width} ${props.proj.rect.height}`}
      aria-hidden="true"
    >
      <For each={overlays()}>
        {(o) =>
          // A getter keeps the prop live: overlays see each new projection.
          o.component({
            get proj() {
              return props.proj;
            },
          })
        }
      </For>
    </svg>
  );
}

/** Text at a screen point, at a constant size, rotated but never upside down [DIM-04, DIM-10]. */
export function OverlayText(props: {
  x: number;
  y: number;
  /** Screen angle of the baseline, degrees, clockwise. */
  angle?: number;
  size: number;
  children: JSX.Element;
  class?: string;
  anchor?: "start" | "middle" | "end";
}) {
  const angle = () => readableAngle(props.angle ?? 0);
  return (
    <text
      class={["overlay-text", props.class]}
      x={props.x}
      y={props.y}
      font-size={String(props.size)}
      text-anchor={props.anchor ?? "middle"}
      dominant-baseline="middle"
      transform={angle() ? `rotate(${angle()} ${props.x} ${props.y})` : undefined}
    >
      {props.children}
    </text>
  );
}
