/** Shows dialog requests as modal <dialog>s, and notices as toasts. */

import { For, onSettled, Show, useContext } from "solid-js";
import { SessionContext } from "../../app/session.ts";

export function DialogHost() {
  const { dialogs } = useContext(SessionContext);
  return (
    <Show when={dialogs.current()}>
      {(req) => {
        let el: HTMLDialogElement | undefined;
        onSettled(() => {
          el?.showModal();
          el?.querySelector<HTMLButtonElement>("button.primary")?.focus();
        });
        return (
          <dialog
            ref={(d) => (el = d)}
            class={["dialog", { wide: req().wide ?? false }]}
            aria-labelledby="dialog-title"
            onCancel={(e) => {
              e.preventDefault();
              dialogs.answer(req().dismissValue);
            }}
          >
            <h2 id="dialog-title">{req().title}</h2>
            <Show when={req().message}>
              <p class="dialog-message">{req().message}</p>
            </Show>
            <Show when={req().body}>{(body) => <div class="dialog-body">{body()()}</div>}</Show>
            <div class="dialog-buttons">
              <For each={req().buttons}>
                {(b) => (
                  <button
                    type="button"
                    class={{ primary: b.primary ?? false, danger: b.danger ?? false }}
                    onClick={() => dialogs.answer(b.value)}
                  >
                    {b.label}
                  </button>
                )}
              </For>
            </div>
          </dialog>
        );
      }}
    </Show>
  );
}

export function Toasts() {
  const { ui } = useContext(SessionContext);
  return (
    <div class="toasts" aria-live="polite">
      <For each={ui.notices()}>
        {(n) => (
          <div class={["toast", n.level]} role={n.level === "error" ? "alert" : "status"}>
            {n.text}
            <button
              type="button"
              class="toast-close"
              aria-label="Dismiss"
              onClick={() => ui.dismiss(n.id)}
            >
              ×
            </button>
          </div>
        )}
      </For>
    </div>
  );
}
