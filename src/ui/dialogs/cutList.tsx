/**
 * The cut list view [OUT-11, DUP-12]: a table that follows the model, CSV export and a print
 * view. Board rows of glued-up panels are indented under their panel; loose items from joints
 * come last.
 */

import { Portal } from "@solidjs/web";
import { createMemo, createSignal, For, Show } from "solid-js";
import type { Session } from "../../app/session.ts";
import { formatForSettings } from "../../model/format.ts";
import { type CutRow, cutList, cutListCsv } from "../../outputs/cutlist.ts";
import { FILE_TYPES, saveText } from "../saveText.ts";
import { weightText } from "../weight.ts";

function size(r: CutRow, fmt: (v: number) => string): string {
  return r.round
    ? `${fmt(r.length)} × ⌀${fmt(r.width)}`
    : `${fmt(r.length)} × ${fmt(r.width)} × ${fmt(r.thickness)}`;
}

function CutTable(props: { rows: CutRow[]; fmt: (v: number) => string }) {
  return (
    <table class="cutlist-table">
      <thead>
        <tr>
          <th scope="col">Label</th>
          <th scope="col">Name</th>
          <th scope="col" class="num">
            Qty
          </th>
          <th scope="col">L × W × T</th>
          <th scope="col">Material</th>
          <th scope="col">Grain</th>
          <th scope="col">Notes</th>
        </tr>
      </thead>
      <tbody>
        <For each={props.rows}>
          {(r) => (
            <tr class={`cut-${r.kind}`} data-label={r.label}>
              <td>{r.label}</td>
              <td class="name">{r.name}</td>
              <td class="num">{r.qty}</td>
              <td class="size">{size(r, props.fmt)}</td>
              <td>{r.material}</td>
              <td>{r.grain}</td>
              <td class="notes">{r.notes}</td>
            </tr>
          )}
        </For>
      </tbody>
    </table>
  );
}

export function saveCsv(name: string, text: string): Promise<"saved" | "cancelled"> {
  return saveText(name, FILE_TYPES.csv, text);
}

export function CutListView(props: { session: Session }) {
  const { store, ui } = props.session;
  const rows = createMemo(() => cutList(store.model()));
  const fmt = (v: number) => formatForSettings(v, store.model().settings);
  const parts = () =>
    rows()
      .filter((r) => r.kind === "part")
      .reduce((n, r) => n + r.qty, 0);
  const [printing, setPrinting] = createSignal(false);
  const title = () => store.model().meta.title;

  const exportCsv = async () => {
    try {
      const r = await saveCsv(`${title()} cut list`, cutListCsv(rows(), fmt));
      if (r === "saved") ui.notify("Cut list exported");
    } catch (e) {
      ui.notify(`The cut list couldn't be saved: ${String(e)}`, "error");
    }
  };

  const print = () => {
    setPrinting(true);
    document.body.classList.add("printing-cutlist");
    const done = () => {
      document.body.classList.remove("printing-cutlist");
      setPrinting(false);
      window.removeEventListener("afterprint", done);
    };
    window.addEventListener("afterprint", done);
    // Let the print view render first.
    requestAnimationFrame(() => {
      window.print();
      setTimeout(done, 0);
    });
  };

  return (
    <div class="cutlist">
      <div class="cutlist-bar">
        <span class="cutlist-summary">
          {rows().filter((r) => r.kind === "part").length} rows · {parts()} parts · weighs{" "}
          {weightText(props.session)}
        </span>
        <button type="button" onClick={() => void exportCsv()}>
          Export CSV…
        </button>
        <button type="button" onClick={print}>
          Print…
        </button>
      </div>
      <Show
        when={rows().length}
        fallback={<p class="cutlist-empty">No parts are in the cut list yet.</p>}
      >
        <div class="cutlist-scroll">
          <CutTable rows={rows()} fmt={fmt} />
        </div>
      </Show>
      <Show when={printing()}>
        <Portal mount={document.body}>
          <div class="cutlist-print">
            <h1>{title()}: cut list</h1>
            <p>
              {new Date().toLocaleDateString()} · {parts()} parts · weighs{" "}
              {weightText(props.session)} · lengths are overall, tenons included
            </p>
            <CutTable rows={rows()} fmt={fmt} />
          </div>
        </Portal>
      </Show>
    </div>
  );
}
