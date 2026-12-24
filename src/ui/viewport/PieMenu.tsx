/**
 * The pie menu [INPUT-21]: a right-drag (lower side switch) opens eight tools round the press
 * point; flick toward one and release to pick it. Drawn only; the pointer stays with the canvas.
 */

import { For, Show, useContext } from "solid-js";
import { SessionContext } from "../../app/session.ts";
import { PIE_DEAD_ZONE, PIE_ITEMS } from "../../input/pie.ts";

const RADIUS = 78;

export function PieMenu() {
  const { ui } = useContext(SessionContext);
  return (
    <Show when={ui.pie()}>
      {(pie) => (
        <div
          class="pie-menu"
          role="menu"
          aria-label="Pie menu"
          style={{ left: `${pie().x}px`, top: `${pie().y}px` }}
        >
          <div class="pie-center" style={{ width: `${PIE_DEAD_ZONE * 2}px` }} />
          <For each={PIE_ITEMS}>
            {(item, i) => {
              const a = (i() * Math.PI) / 4;
              return (
                <div
                  class={["pie-item", { active: pie().sector === i() }]}
                  role="menuitem"
                  tabindex="-1"
                  aria-current={pie().sector === i() ? "true" : "false"}
                  style={{
                    left: `calc(50% + ${Math.sin(a) * RADIUS}px)`,
                    top: `calc(50% - ${Math.cos(a) * RADIUS}px)`,
                  }}
                >
                  {item.label}
                </div>
              );
            }}
          </For>
        </div>
      )}
    </Show>
  );
}
