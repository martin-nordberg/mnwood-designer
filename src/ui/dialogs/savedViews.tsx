/**
 * Saved views [VIEW-08]: save the active view (camera, parts shown, explode, X-ray, section) under a
 * name, show one again, update, rename or delete it. Sheets can draw from them.
 */

import { createSignal, For, Show } from "solid-js";
import { restoreView, saveCurrentView } from "../../app/savedViews.ts";
import type { Session } from "../../app/session.ts";
import { deleteView, renameView } from "../../commands/viewCommands.ts";
import type { SavedView } from "../../model/types.ts";

function SavedViewsForm(props: { session: Session }) {
  const { store, ui } = props.session;
  const views = () => Object.values(store.model().savedViews) as SavedView[];
  const nextName = () => {
    const names = new Set(views().map((v) => v.name));
    let n = views().length + 1;
    while (names.has(`View ${n}`)) n++;
    return `View ${n}`;
  };
  const [name, setName] = createSignal(nextName());
  const [error, setError] = createSignal("");
  const save = () => {
    const r = saveCurrentView(props.session, name());
    if (!r.ok) return setError(r.error);
    setError("");
    ui.notify(`Saved view ${name().trim()}`);
    setName(nextName());
  };
  return (
    <div class="saved-views">
      <div class="saved-views-new">
        <input
          type="text"
          class="prop-text"
          aria-label="New view name"
          value={name()}
          onInput={(e) => setName(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") save();
          }}
        />
        <button type="button" onClick={save}>
          Save current view
        </button>
      </div>
      <Show when={error()}>
        <p class="prop-problem" role="alert">
          {error()}
        </p>
      </Show>
      <Show
        when={views().length}
        fallback={<p class="dialog-note">No saved views yet. Sheets can draw from saved views.</p>}
      >
        <ul class="saved-views-list">
          <For each={views()}>
            {(v) => (
              <li>
                <input
                  type="text"
                  class="prop-text"
                  aria-label={`Name of ${v.name}`}
                  value={v.name}
                  onChange={(e) => {
                    const r = store.dispatch(renameView, { id: v.id, name: e.currentTarget.value });
                    if (!r.ok) e.currentTarget.value = v.name;
                  }}
                />
                <span class="saved-views-tags">
                  {[
                    v.camera.kind === "free" ? "Free" : v.camera.kind,
                    v.explode > 0 ? "exploded" : "",
                    v.xray ? "X-ray" : "",
                    v.section?.on ? "section" : "",
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </span>
                <button type="button" onClick={() => restoreView(props.session, v.id)}>
                  Show
                </button>
                <button
                  type="button"
                  title="Replace with the active view as it stands"
                  onClick={() => {
                    const r = saveCurrentView(props.session, v.name, v.id);
                    if (!r.ok) setError(r.error);
                  }}
                >
                  Update
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${v.name}`}
                  onClick={() => store.dispatch(deleteView, { id: v.id })}
                >
                  Delete
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </div>
  );
}

export function runSavedViewsDialog(session: Session): Promise<string> {
  return session.dialogs.ask({
    title: "Saved views",
    message:
      "The active view: its direction and zoom, the parts shown, explode, X-ray and section plane.",
    body: () => <SavedViewsForm session={session} />,
    buttons: [{ label: "Done", value: "done", primary: true }],
    dismissValue: "done",
  });
}
