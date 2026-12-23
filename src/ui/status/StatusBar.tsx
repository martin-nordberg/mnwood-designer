/** Status bar [UI-05, COLL-07]: tool and prompt, cursor coordinates from the UCS origin, selection. */

import { Show, useContext } from "solid-js";
import { ActionsContext } from "../../app/context.ts";
import { SessionContext } from "../../app/session.ts";
import { formatForSettings } from "../../model/format.ts";

export function StatusBar() {
  const { store, ui, selection } = useContext(SessionContext);
  const actions = useContext(ActionsContext);
  const s = () => store.model().settings;
  const toolLabel = () =>
    ui.tool() === "create"
      ? `Create ${actions.get(`create.${ui.create().kind}`).label.toLowerCase()}`
      : actions.get(`tool.${ui.tool()}`).label;
  const coords = () => {
    const c = ui.cursor();
    if (!c) return "";
    const o = store.model().ucsOrigin;
    return ["X", "Y", "Z"]
      .map((axis, k) => `${axis} ${formatForSettings((c[k] ?? 0) - (o[k] ?? 0), s())}`)
      .join("  ");
  };
  return (
    <div class="status">
      <span class="status-tool">{toolLabel()}</span>
      <span class="status-prompt" aria-live="polite">
        {ui.prompt()}
      </span>
      <Show when={s().sketchMode}>
        <span class="status-flag" title="Collision prevention is off [COLL-07]">
          Sketch mode
        </span>
      </Show>
      <Show when={store.dirty()}>
        <span class="status-flag subtle" title="There are unsaved changes">
          Unsaved
        </span>
      </Show>
      <span class="status-coords">{coords()}</span>
      <span class="status-sel">
        {selection.items().length ? `${selection.items().length} selected` : ""}
      </span>
    </div>
  );
}
