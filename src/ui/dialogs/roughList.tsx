/**
 * The rough lumber list (design §14.2) [OUT-12, OUT-13]: rough sizes and nominal thickness per
 * part, board feet per species and in total (with the waste factor), and sheet goods by area
 * with a sheet count. Follows the model; CSV export and print, like the cut list.
 */

import { Portal } from "@solidjs/web";
import { createMemo, createSignal, For, Show } from "solid-js";
import type { Session } from "../../app/session.ts";
import { formatForSettings } from "../../model/format.ts";
import { type RoughList, roughList, roughListCsv } from "../../outputs/roughlist.ts";
import { saveCsv } from "./cutList.tsx";

function Tables(props: {
  list: RoughList;
  fmt: (v: number) => string;
  metric: boolean;
  waste: number;
}) {
  const bf = (v: number) => v.toFixed(2);
  return (
    <>
      <table class="cutlist-table rough-table">
        <thead>
          <tr>
            <th scope="col">Label</th>
            <th scope="col">Name</th>
            <th scope="col" class="num">
              Qty
            </th>
            <th scope="col">Species</th>
            <th scope="col">Nominal</th>
            <th scope="col">Rough L × W</th>
            <th scope="col" class="num">
              Bd ft
            </th>
            <Show when={props.metric}>
              <th scope="col" class="num">
                m³
              </th>
            </Show>
            <th scope="col">Notes</th>
          </tr>
        </thead>
        <tbody>
          <For each={props.list.rows}>
            {(r) => (
              <tr data-label={r.label}>
                <td>{r.label}</td>
                <td class="name">{r.name}</td>
                <td class="num">{r.qty}</td>
                <td>{r.species}</td>
                <td>{r.nominal}</td>
                <td class="size">
                  {props.fmt(r.length)} × {props.fmt(r.width)}
                </td>
                <td class="num">{bf(r.boardFeet)}</td>
                <Show when={props.metric}>
                  <td class="num">{r.volume.toFixed(4)}</td>
                </Show>
                <td class="notes">{r.note ?? ""}</td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
      <h3 class="rough-heading">Board feet by species</h3>
      <table class="cutlist-table rough-totals">
        <thead>
          <tr>
            <th scope="col">Species</th>
            <th scope="col">Nominal</th>
            <th scope="col" class="num">
              Bd ft
            </th>
            <th scope="col" class="num">
              With {Math.round(props.waste * 100)}% waste
            </th>
          </tr>
        </thead>
        <tbody>
          <For each={props.list.species}>
            {(s) => (
              <tr data-species={`${s.species} ${s.nominal}`}>
                <td>{s.species}</td>
                <td>{s.nominal}</td>
                <td class="num">{bf(s.boardFeet)}</td>
                <td class="num">{bf(s.withWaste)}</td>
              </tr>
            )}
          </For>
          <tr class="rough-total" data-species="total">
            <td>Total</td>
            <td />
            <td class="num">{bf(props.list.total.boardFeet)}</td>
            <td class="num">{bf(props.list.total.withWaste)}</td>
          </tr>
        </tbody>
      </table>
      <Show when={props.list.sheets.length}>
        <h3 class="rough-heading">Sheet goods</h3>
        <table class="cutlist-table rough-sheets">
          <thead>
            <tr>
              <th scope="col">Material</th>
              <th scope="col">Thickness</th>
              <th scope="col" class="num">
                Parts
              </th>
              <th scope="col" class="num">
                Area ({props.metric ? "m²" : "sq ft"})
              </th>
              <th scope="col" class="num">
                Sheets ({props.metric ? "1220 × 2440" : "4 × 8 ft"})
              </th>
            </tr>
          </thead>
          <tbody>
            <For each={props.list.sheets}>
              {(s) => (
                <tr data-sheet={s.material}>
                  <td>{s.material}</td>
                  <td>{props.fmt(s.thickness)}</td>
                  <td class="num">{s.parts}</td>
                  <td class="num">{s.area.toFixed(2)}</td>
                  <td class="num">{s.sheets}</td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </Show>
    </>
  );
}

export function RoughListView(props: { session: Session }) {
  const { store, ui } = props.session;
  const list = createMemo(() => roughList(store.model()));
  const settings = () => store.model().settings;
  const fmt = (v: number) => formatForSettings(v, settings());
  const metric = () => settings().units === "mm";
  const title = () => store.model().meta.title;
  const [printing, setPrinting] = createSignal(false);

  const exportCsv = async () => {
    try {
      const r = await saveCsv(
        `${title()} rough lumber`,
        roughListCsv(list(), fmt, settings().units),
      );
      if (r === "saved") ui.notify("Rough lumber list exported");
    } catch (e) {
      ui.notify(`The rough lumber list couldn't be saved: ${String(e)}`, "error");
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
    requestAnimationFrame(() => {
      window.print();
      setTimeout(done, 0);
    });
  };

  const allowances = () => {
    const a = settings().allowances;
    return `+${fmt(a.length)} length, +${fmt(a.width)} width, thickness to the next nominal above finished + ${fmt(a.thickness)}`;
  };

  return (
    <div class="cutlist">
      <div class="cutlist-bar">
        <span class="cutlist-summary">{allowances()}</span>
        <button type="button" onClick={() => void exportCsv()}>
          Export CSV…
        </button>
        <button type="button" onClick={print}>
          Print…
        </button>
      </div>
      <Show
        when={list().rows.length || list().sheets.length}
        fallback={<p class="cutlist-empty">No wood parts are in the cut list yet.</p>}
      >
        <div class="cutlist-scroll">
          <Tables list={list()} fmt={fmt} metric={metric()} waste={settings().wasteFactor} />
        </div>
      </Show>
      <Show when={printing()}>
        <Portal mount={document.body}>
          <div class="cutlist-print">
            <h1>{title()}: rough lumber</h1>
            <p>
              {new Date().toLocaleDateString()} · {allowances()}
            </p>
            <Tables list={list()} fmt={fmt} metric={metric()} waste={settings().wasteFactor} />
          </div>
        </Portal>
      </Show>
    </div>
  );
}
