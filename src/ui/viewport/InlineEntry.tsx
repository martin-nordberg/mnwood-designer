/**
 * Exact entry during a drag [SEL-04, SEL-15]: typing a number opens this box next to the pointer.
 * Values are separated by commas ("24, 11 1/4"); Enter applies, Escape closes.
 */

import { onSettled } from "solid-js";
import type { EntryState } from "../../tools/host.ts";

export function InlineEntry(props: {
  state: EntryState;
  onSubmit: (text: string) => void;
  onCancel: () => void;
}) {
  let input: HTMLInputElement | undefined;
  onSettled(() => {
    if (!input) return;
    input.value = props.state.initial;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  });
  return (
    <div
      class="inline-entry"
      style={{ left: `${props.state.x + 16}px`, top: `${props.state.y + 16}px` }}
    >
      <label>
        <span class="inline-entry-labels">{props.state.labels.join(", ")}</span>
        <input
          ref={(el) => (input = el)}
          aria-label={`Exact ${props.state.labels.join(", ")}`}
          aria-invalid={props.state.error ? "true" : "false"}
          spellcheck={false}
          autocomplete="off"
          onKeyDown={(e) => {
            if (e.key === "Enter") props.onSubmit(e.currentTarget.value);
            else if (e.key === "Escape") props.onCancel();
            else return;
            e.preventDefault();
            e.stopPropagation();
          }}
          onBlur={() => props.onCancel()}
        />
      </label>
      {props.state.error ? (
        <span class="inline-entry-error" role="alert">
          {props.state.error}
        </span>
      ) : null}
    </div>
  );
}
