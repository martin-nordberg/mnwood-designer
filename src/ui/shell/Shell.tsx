/**
 * The window layout [UI-01, UI-07, UI-10] (design §12.1): menu bar / toolbar /
 * [parts tree | viewports | properties] / problems drawer / status bar. Pane sizes and
 * open/closed state are saved in preferences.
 */

import type { JSX } from "@solidjs/web";
import { useContext } from "solid-js";
import { SessionContext } from "../../app/session.ts";
import { Splitter } from "./Splitter.tsx";

export interface ShellProps {
  menubar: JSX.Element;
  toolbar: JSX.Element;
  left: JSX.Element;
  center: JSX.Element;
  right: JSX.Element;
  bottom: JSX.Element;
  bottomTitle: JSX.Element;
  status: JSX.Element;
}

export const PANE_LIMITS = {
  left: [160, 520],
  right: [220, 560],
  bottom: [60, 420],
} as const;

const clamp = (v: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, v));

export function Shell(props: ShellProps) {
  const { prefs } = useContext(SessionContext);
  const layout = () => prefs.prefs().layout;

  const resize = (pane: "left" | "right" | "bottom", delta: number) =>
    prefs.update((p) => {
      p.layout[pane] = clamp(p.layout[pane] + delta, PANE_LIMITS[pane]);
      if (pane === "left") p.layout.leftOpen = true;
      if (pane === "right") p.layout.rightOpen = true;
      if (pane === "bottom") p.layout.bottomOpen = true;
    });
  const toggle = (key: "leftOpen" | "rightOpen" | "bottomOpen") =>
    prefs.update((p) => {
      p.layout[key] = !p.layout[key];
    });

  return (
    <div
      class="shell"
      style={{
        "--left": layout().leftOpen ? `${layout().left}px` : "0px",
        "--right": layout().rightOpen ? `${layout().right}px` : "0px",
        "--bottom": layout().bottomOpen ? `${layout().bottom}px` : "0px",
      }}
    >
      <header class="shell-menubar">{props.menubar}</header>
      <div class="shell-toolbar">{props.toolbar}</div>
      <aside class={["shell-left", { closed: !layout().leftOpen }]} aria-label="Parts">
        {props.left}
      </aside>
      <Splitter
        direction="col"
        label="Parts pane"
        area="lsplit"
        onDrag={(d) => resize("left", d)}
        onToggle={() => toggle("leftOpen")}
      />
      <main class="shell-center">{props.center}</main>
      <Splitter
        direction="col"
        label="Properties pane"
        area="rsplit"
        onDrag={(d) => resize("right", -d)}
        onToggle={() => toggle("rightOpen")}
      />
      <aside class={["shell-right", { closed: !layout().rightOpen }]} aria-label="Properties">
        {props.right}
      </aside>
      <section class={["shell-bottom", { closed: !layout().bottomOpen }]} aria-label="Problems">
        <Splitter
          direction="row"
          label="Problems drawer"
          onDrag={(d) => resize("bottom", -d)}
          onToggle={() => toggle("bottomOpen")}
        />
        <button
          type="button"
          class="drawer-tab"
          onClick={() => toggle("bottomOpen")}
          aria-expanded={layout().bottomOpen ? "true" : "false"}
        >
          {props.bottomTitle}
        </button>
        <div class="shell-bottom-body">{props.bottom}</div>
      </section>
      <footer class="shell-status">{props.status}</footer>
    </div>
  );
}
