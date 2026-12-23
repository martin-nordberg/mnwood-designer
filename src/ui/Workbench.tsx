/** The main window: the shell filled with the menu bar, toolbar, panes and viewports. */

import { useContext } from "solid-js";
import { SessionContext } from "../app/session.ts";
import { Shell } from "./shell/Shell.tsx";

export function Workbench() {
  const session = useContext(SessionContext);
  return (
    <Shell
      menubar={<div class="menubar-placeholder">{session.store.model().meta.title}</div>}
      toolbar={<div class="toolbar-placeholder" />}
      left={<div class="pane-placeholder">Parts</div>}
      center={<div class="viewports-placeholder" />}
      right={<div class="pane-placeholder">Properties</div>}
      bottomTitle={<span>Problems</span>}
      bottom={<div class="pane-placeholder">No problems</div>}
      status={<div class="status-placeholder">Ready</div>}
    />
  );
}
