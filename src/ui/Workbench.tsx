/** The main window: the shell filled with the menu bar, toolbar, panes and viewports. */

import { onSettled, useContext } from "solid-js";
import { createActions } from "../app/actions.ts";
import { ActionsContext } from "../app/context.ts";
import { SessionContext } from "../app/session.ts";
import { MenuBar } from "./menubar/MenuBar.tsx";
import { PropertiesPane } from "./properties/PropertiesPane.tsx";
import { Shell } from "./shell/Shell.tsx";
import { Toolbar } from "./toolbar/Toolbar.tsx";
import { PartsTree } from "./tree/PartsTree.tsx";

/** True when the key belongs to a text field rather than to a shortcut. */
export function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  return (
    target instanceof HTMLInputElement &&
    !["button", "checkbox", "radio", "range"].includes(target.type)
  );
}

export function Workbench() {
  const session = useContext(SessionContext);
  const actions = createActions(session);

  onSettled(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat) return;
      // Undo/redo and save work everywhere; single-key shortcuts only outside text fields.
      if (isTyping(e.target) && !(e.ctrlKey || e.metaKey)) return;
      if (isTyping(e.target) && /^[zyxcva]$/i.test(e.key)) return; // the field's own clipboard/undo
      if (actions.handleKey(e)) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <ActionsContext value={actions}>
      <Shell
        menubar={
          <div class="menubar-row">
            <MenuBar />
            <span class="doc-title">{session.store.model().meta.title}</span>
          </div>
        }
        toolbar={<Toolbar />}
        left={<PartsTree />}
        center={<div class="viewports-placeholder" />}
        right={<PropertiesPane />}
        bottomTitle={<span>Problems</span>}
        bottom={<div class="pane-placeholder">No problems</div>}
        status={<div class="status-placeholder">Ready</div>}
      />
    </ActionsContext>
  );
}
