/** Building blocks for the properties pane: rows, sections, accordions and store bindings. */

import type { JSX } from "@solidjs/web";
import { createSignal, For, Show, useContext } from "solid-js";
import { SessionContext } from "../../app/session.ts";
import type { Command } from "../../commands/command.ts";
import { MATERIAL_GROUPS } from "./materials.ts";

/** Dispatch helpers for controls: previews while dragging, one undo step per commit [PROP-09]. */
export function useEdit() {
  const { store, ui } = useContext(SessionContext);
  const report = (r: { ok: boolean; error?: string }) => {
    if (!r.ok && r.error) ui.notify(r.error, "error");
  };
  return {
    run<A>(command: Command<A>, args: A) {
      if (store.inPreview()) {
        report(store.preview(command, args));
        store.commit();
      } else report(store.dispatch(command, args));
    },
    preview<A>(command: Command<A>, args: A) {
      if (!store.inPreview()) store.beginPreview();
      report(store.preview(command, args));
    },
    cancel() {
      if (store.inPreview()) store.cancel();
    },
  };
}

export function Row(props: { label: string; children: JSX.Element; for?: string; hint?: string }) {
  return (
    <div class="prop-row" title={props.hint}>
      <span class="prop-label">{props.label}</span>
      <div class="prop-value">{props.children}</div>
    </div>
  );
}

export function Section(props: { title: string; children: JSX.Element }) {
  return (
    <section class="prop-section">
      <h3>{props.title}</h3>
      {props.children}
    </section>
  );
}

/** A collapsible section [PROP-01]; starts open unless told otherwise. */
export function Accordion(props: {
  title: string;
  count?: number;
  open?: boolean;
  children: JSX.Element;
}) {
  const [open, setOpen] = createSignal(() => props.open ?? true);
  return (
    <section class={["prop-section", "accordion", { open: open() }]}>
      <h3>
        <button
          type="button"
          class="accordion-head"
          aria-expanded={open() ? "true" : "false"}
          onClick={() => setOpen(!open())}
        >
          <span class="accordion-caret" aria-hidden="true">
            {open() ? "▾" : "▸"}
          </span>
          {props.title}
          <Show when={props.count !== undefined}>
            <span class="badge">{props.count}</span>
          </Show>
        </button>
      </h3>
      <Show when={open()}>
        <div class="accordion-body">{props.children}</div>
      </Show>
    </section>
  );
}

/** A text field that commits on Enter or blur and reverts on Escape. */
export function TextField(props: {
  label: string;
  value: string;
  multiline?: boolean;
  /** Offered as completions (a datalist). */
  suggestions?: readonly string[];
  placeholder?: string;
  onCommit: (v: string) => void;
}) {
  const [draft, setDraft] = createSignal(() => props.value);
  const listId = `suggest-${Math.random().toString(36).slice(2, 9)}`;
  const commit = (el: HTMLInputElement | HTMLTextAreaElement) => {
    if (el.value === props.value) return;
    props.onCommit(el.value);
    // A refused edit leaves the stored value: show it again rather than the rejected text.
    queueMicrotask(() => {
      if (el.value !== props.value) {
        el.value = props.value;
        setDraft(props.value);
      }
    });
  };
  return (
    <Show
      when={props.multiline}
      fallback={
        <>
          <input
            class="prop-text"
            type="text"
            list={props.suggestions ? listId : undefined}
            placeholder={props.placeholder}
            aria-label={props.label}
            value={draft()}
            onInput={(e) => setDraft(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") {
                e.currentTarget.value = props.value;
                setDraft(props.value);
                e.currentTarget.blur();
              }
            }}
            onBlur={(e) => commit(e.currentTarget)}
          />
          <Show when={props.suggestions}>
            {(list) => (
              <datalist id={listId}>
                <For each={list()}>{(n) => <option value={n} />}</For>
              </datalist>
            )}
          </Show>
        </>
      }
    >
      <textarea
        class="prop-text"
        rows="3"
        aria-label={props.label}
        value={draft()}
        onInput={(e) => setDraft(e.currentTarget.value)}
        onBlur={(e) => commit(e.currentTarget)}
      />
    </Show>
  );
}

export function Check(props: {
  label: string;
  checked: boolean;
  mixed?: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label class="prop-check">
      <input
        type="checkbox"
        checked={props.checked}
        ref={(el) => {
          el.indeterminate = props.mixed ?? false;
        }}
        onChange={(e) => props.onChange(e.currentTarget.checked)}
      />
      {props.label}
    </label>
  );
}

export function Choice<T extends string>(props: {
  label: string;
  value: T | "";
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <select
      class="prop-select"
      aria-label={props.label}
      onChange={(e) => props.onChange(e.currentTarget.value as T)}
    >
      <Show when={props.value === ""}>
        <option value="" selected>
          (mixed)
        </option>
      </Show>
      <For each={props.options}>
        {(o) => (
          <option value={o.value} selected={o.value === props.value}>
            {o.label}
          </option>
        )}
      </For>
    </select>
  );
}

/** Material picker grouped by kind; `value` is "kind:id" or "" when mixed. */
export function MaterialChoice(props: {
  value: string;
  kinds?: ("species" | "sheet" | "nonwood")[];
  onChange: (v: string) => void;
}) {
  const groups = () => MATERIAL_GROUPS.filter((g) => !props.kinds || props.kinds.includes(g.kind));
  return (
    <select
      class="prop-select"
      aria-label="Material"
      onChange={(e) => props.onChange(e.currentTarget.value)}
    >
      <Show when={props.value === ""}>
        <option value="" selected>
          (mixed)
        </option>
      </Show>
      <For each={groups()}>
        {(g) => (
          <optgroup label={g.label}>
            <For each={g.items}>
              {(m) => (
                <option value={`${g.kind}:${m.id}`} selected={`${g.kind}:${m.id}` === props.value}>
                  {m.name}
                </option>
              )}
            </For>
          </optgroup>
        )}
      </For>
    </select>
  );
}
