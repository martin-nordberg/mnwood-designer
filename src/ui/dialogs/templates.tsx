/** New from template [LIB-01]: pick a blank or an example; it opens in a new window. */

import { createSignal, For } from "solid-js";
import type { Session } from "../../app/session.ts";
import { TEMPLATES } from "../../app/templates.ts";

export async function runTemplateDialog(session: Session): Promise<void> {
  const [picked, setPicked] = createSignal(TEMPLATES[0]?.id ?? "", { ownedWrite: true });
  const answer = await session.dialogs.ask({
    title: "New from template",
    message: "It opens in a new window as an unsaved model.",
    body: () => (
      <div class="template-list" role="radiogroup" aria-label="Templates">
        <For each={TEMPLATES}>
          {(t) => (
            <label class={["template-row", { selected: picked() === t.id }]}>
              <input
                type="radio"
                name="template"
                value={t.id}
                checked={picked() === t.id}
                onChange={() => setPicked(t.id)}
              />
              <span class="template-name">{t.name}</span>
              <span class="template-desc">{t.description}</span>
            </label>
          )}
        </For>
      </div>
    ),
    buttons: [
      { label: "Create", value: "ok", primary: true },
      { label: "Cancel", value: "cancel" },
    ],
    dismissValue: "cancel",
  });
  if (answer === "ok") session.files.newWindow(picked());
}
