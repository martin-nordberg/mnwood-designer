/** Ask for a line of text in a dialog (a name, say); undefined when cancelled. */

import type { Dialogs } from "../../app/dialogs.ts";

export async function askText(
  dialogs: Dialogs,
  options: { title: string; label: string; value: string; ok?: string; message?: string },
): Promise<string | undefined> {
  let text = options.value;
  const answer = await dialogs.ask({
    title: options.title,
    message: options.message,
    body: () => (
      <label class="pref-row prompt-row">
        <span>{options.label}</span>
        <input
          type="text"
          class="prop-text"
          aria-label={options.label}
          value={options.value}
          ref={(el) => queueMicrotask(() => el.select())}
          onInput={(e) => {
            text = e.currentTarget.value;
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              dialogs.answer("ok");
            }
          }}
        />
      </label>
    ),
    buttons: [
      { label: options.ok ?? "OK", value: "ok", primary: true },
      { label: "Cancel", value: "cancel" },
    ],
    dismissValue: "cancel",
  });
  const t = text.trim();
  return answer === "ok" && t ? t : undefined;
}
