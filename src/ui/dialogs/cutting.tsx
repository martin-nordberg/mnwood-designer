/**
 * Stock and cutting diagrams (design §14.3) [OUT-10]: the boards and sheets on hand, edited in
 * place (each change is one undo step), and the cut list laid out on them, with what more to
 * buy. Follows the model; SVG export and print.
 */

import { Portal } from "@solidjs/web";
import { createMemo, createSignal, For, Show } from "solid-js";
import type { Session } from "../../app/session.ts";
import { setStock } from "../../commands/modelCommands.ts";
import { SHEET_MATERIALS, SPECIES, sheetThicknesses } from "../../data/index.ts";
import { formatForSettings } from "../../model/format.ts";
import type { StockInventory } from "../../model/types.ts";
import {
  type CuttingResult,
  cuttingDiagrams,
  cuttingSvg,
  layoutSvg,
} from "../../outputs/cutting.ts";
import { nominalLabel } from "../../outputs/roughlist.ts";
import { MeasureInput } from "../measure/MeasureInput.tsx";
import { FILE_TYPES, saveText } from "../saveText.ts";

type Board = StockInventory["boards"][number];
type Sheet = StockInventory["sheets"][number];

/** The diagrams at a scale where the longest stock is about this many pixels. */
const VIEW_PX = 860;

function Diagrams(props: { result: CuttingResult; fmt: (v: number) => string; scale: number }) {
  return (
    <>
      <For each={props.result.layouts}>
        {(l, i) => (
          <figure
            class="cd-figure"
            data-stock={`${l.kind} ${i() + 1}`}
            innerHTML={layoutSvg(l, props.fmt, props.scale)}
          />
        )}
      </For>
      <Show when={props.result.short.length}>
        <h3 class="rough-heading">Extra stock needed</h3>
        <table class="cutlist-table cd-short">
          <thead>
            <tr>
              <th scope="col">Stock</th>
              <th scope="col">Pieces that don't fit</th>
              <th scope="col">Buy</th>
            </tr>
          </thead>
          <tbody>
            <For each={props.result.short}>
              {(s) => (
                <tr data-group={s.group}>
                  <td>{s.group}</td>
                  <td>
                    {s.pieces
                      .map(
                        (p) =>
                          `${p.qty > 1 ? `${p.qty} × ` : ""}${p.label} ${p.name} (${props.fmt(p.length)} × ${props.fmt(p.width)})`,
                      )
                      .join("; ")}
                  </td>
                  <td>
                    {s.buy.count} {s.kind === "sheet" ? "sheet" : "board"}
                    {s.buy.count === 1 ? "" : "s"}, {props.fmt(s.buy.length)}
                    {s.buy.widthGiven ? ` × ${props.fmt(s.buy.width)}` : ""}
                  </td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </Show>
    </>
  );
}

export function CuttingView(props: { session: Session }) {
  const { store, ui } = props.session;
  const model = () => store.model();
  const settings = () => model().settings;
  const units = () => settings().units;
  const stock = () => model().stock;
  const result = createMemo(() => cuttingDiagrams(model()));
  const fmt = (v: number) => formatForSettings(v, settings());
  const scale = () => {
    const longest = Math.max(1, ...result().layouts.map((l) => l.length));
    return VIEW_PX / longest;
  };
  const nominals = () => settings().nominalThicknesses;
  /** A stock thickness not in the catalog list (a part's own) is offered too. */
  const withCurrent = (list: readonly { label: string; value: number }[], t: number) =>
    list.some((x) => Math.abs(x.value - t) < 1e-6)
      ? list
      : [...list, { label: formatForSettings(t, settings(), { withUnit: true }), value: t }].sort(
          (a, b) => a.value - b.value,
        );
  const title = () => model().meta.title;
  const [printing, setPrinting] = createSignal(false);

  const commit = (next: StockInventory, what?: string) => {
    const r = store.dispatch(setStock, { stock: next, what });
    if (!r.ok) ui.notify(r.error, "error");
  };
  const editBoard = (i: number, change: Partial<Board>) =>
    commit({
      ...stock(),
      boards: stock().boards.map((b, k) => {
        if (k !== i) return b;
        const next = { ...b, ...change };
        if (next.width === undefined || next.width <= 0) delete next.width;
        return next;
      }),
    });
  const editSheet = (i: number, change: Partial<Sheet>) =>
    commit({
      ...stock(),
      sheets: stock().sheets.map((s, k) => (k === i ? { ...s, ...change } : s)),
    });
  const addBoard = () =>
    commit(
      {
        ...stock(),
        boards: [
          ...stock().boards,
          {
            species: stock().boards.at(-1)?.species ?? "cherry",
            thickness: nominals()[0] ?? 1,
            length: units() === "in" ? 96 : 2400,
            count: 1,
          },
        ],
      },
      "Add stock board",
    );
  const addSheet = () => {
    const material = stock().sheets.at(-1)?.material ?? "baltic-birch";
    const t = sheetThicknesses(material, units());
    commit(
      {
        ...stock(),
        sheets: [
          ...stock().sheets,
          {
            material,
            thickness: t.at(-1)?.value ?? (units() === "in" ? 0.75 : 18),
            length: units() === "in" ? 96 : 2440,
            width: units() === "in" ? 48 : 1220,
            count: 1,
          },
        ],
      },
      "Add stock sheet",
    );
  };
  /** Add the shortfall's suggestions to the inventory. */
  const addNeeded = () => {
    const next = structuredClone(stock());
    for (const s of result().short) {
      const mat = { id: s.material };
      if (s.kind === "sheet")
        next.sheets.push({
          material: mat.id,
          thickness: s.thickness,
          length: s.buy.length,
          width: s.buy.width,
          count: s.buy.count,
        });
      else
        next.boards.push({
          species: mat.id,
          thickness: s.thickness,
          length: s.buy.length,
          ...(s.buy.widthGiven ? { width: s.buy.width } : {}),
          count: s.buy.count,
        });
    }
    commit(next, "Add needed stock");
  };

  const exportSvg = async () => {
    try {
      const svg = cuttingSvg(result(), fmt, scale(), `${title()}: cutting diagrams`);
      const r = await saveText(`${title()} cutting diagrams`, FILE_TYPES.svg, svg);
      if (r === "saved") ui.notify("Cutting diagrams exported");
    } catch (e) {
      ui.notify(`The cutting diagrams couldn't be saved: ${String(e)}`, "error");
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

  const len = (
    label: string,
    value: number,
    commitV: (v: number) => void,
    field: "length" | "thickness" = "length",
  ) => (
    <MeasureInput
      label={label}
      field={field}
      slider={false}
      value={value}
      settings={settings()}
      onCommit={commitV}
    />
  );
  const count = (label: string, value: number, set: (n: number) => void) => (
    <input
      class="prop-number cd-count"
      type="number"
      min="0"
      step="1"
      aria-label={label}
      value={value}
      onChange={(e) => {
        const n = Math.round(Number(e.currentTarget.value));
        if (n >= 0) set(n);
      }}
    />
  );

  return (
    <div class="cutlist cutting">
      <div class="cutlist-bar">
        <span class="cutlist-summary">
          Solid wood at rough size (see Rough lumber); sheet goods at finished size.
        </span>
        <button type="button" onClick={() => void exportSvg()} disabled={!result().layouts.length}>
          Export SVG…
        </button>
        <button type="button" onClick={print} disabled={!result().layouts.length}>
          Print…
        </button>
      </div>
      <div class="cutlist-scroll">
        <section class="cd-stock-editor" aria-label="Stock on hand">
          <h3 class="rough-heading">Boards on hand</h3>
          <table class="cutlist-table cd-stock-table">
            <thead>
              <tr>
                <th scope="col">Species</th>
                <th scope="col">Thickness</th>
                <th scope="col">Length</th>
                <th scope="col">Width (blank: narrow)</th>
                <th scope="col">Count</th>
                <th scope="col" />
              </tr>
            </thead>
            <tbody>
              <For each={stock().boards}>
                {(b, i) => (
                  <tr data-board={i()}>
                    <td>
                      <select
                        class="prop-select"
                        aria-label={`Board ${i() + 1} species`}
                        onChange={(e) => editBoard(i(), { species: e.currentTarget.value })}
                      >
                        <For each={SPECIES}>
                          {(s) => (
                            <option value={s.id} selected={s.id === b.species}>
                              {s.name}
                            </option>
                          )}
                        </For>
                      </select>
                    </td>
                    <td>
                      <select
                        class="prop-select"
                        aria-label={`Board ${i() + 1} thickness`}
                        onChange={(e) =>
                          editBoard(i(), { thickness: Number(e.currentTarget.value) })
                        }
                      >
                        <For each={nominals()}>
                          {(t) => (
                            <option value={String(t)} selected={Math.abs(t - b.thickness) < 1e-9}>
                              {nominalLabel(t, units())}
                            </option>
                          )}
                        </For>
                      </select>
                    </td>
                    <td>
                      {len(`Board ${i() + 1} length`, b.length, (length) =>
                        editBoard(i(), { length }),
                      )}
                    </td>
                    <td>
                      <MeasureInput
                        label={`Board ${i() + 1} width`}
                        field="length"
                        slider={false}
                        value={b.width ?? Number.NaN}
                        settings={settings()}
                        onCommit={(width) =>
                          editBoard(i(), { width: width > 0 ? width : undefined })
                        }
                      />
                    </td>
                    <td>
                      {count(`Board ${i() + 1} count`, b.count, (n) =>
                        editBoard(i(), { count: n }),
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        aria-label={`Remove board ${i() + 1}`}
                        onClick={() =>
                          commit(
                            { ...stock(), boards: stock().boards.filter((_, k) => k !== i()) },
                            "Remove stock board",
                          )
                        }
                      >
                        ×
                      </button>
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
          <h3 class="rough-heading">Sheets on hand</h3>
          <table class="cutlist-table cd-stock-table">
            <thead>
              <tr>
                <th scope="col">Material</th>
                <th scope="col">Thickness</th>
                <th scope="col">Length</th>
                <th scope="col">Width</th>
                <th scope="col">Count</th>
                <th scope="col" />
              </tr>
            </thead>
            <tbody>
              <For each={stock().sheets}>
                {(s, i) => (
                  <tr data-sheet={i()}>
                    <td>
                      <select
                        class="prop-select"
                        aria-label={`Sheet ${i() + 1} material`}
                        onChange={(e) => {
                          const material = e.currentTarget.value;
                          const t = sheetThicknesses(material, units());
                          const keep = t.some((x) => Math.abs(x.value - s.thickness) < 1e-6);
                          editSheet(i(), {
                            material,
                            thickness: keep ? s.thickness : (t.at(-1)?.value ?? s.thickness),
                          });
                        }}
                      >
                        <For each={SHEET_MATERIALS}>
                          {(m) => (
                            <option value={m.id} selected={m.id === s.material}>
                              {m.name}
                            </option>
                          )}
                        </For>
                      </select>
                    </td>
                    <td>
                      <select
                        class="prop-select"
                        aria-label={`Sheet ${i() + 1} thickness`}
                        onChange={(e) =>
                          editSheet(i(), { thickness: Number(e.currentTarget.value) })
                        }
                      >
                        <For each={withCurrent(sheetThicknesses(s.material, units()), s.thickness)}>
                          {(t) => (
                            <option
                              value={String(t.value)}
                              selected={Math.abs(t.value - s.thickness) < 1e-6}
                            >
                              {t.label}
                            </option>
                          )}
                        </For>
                      </select>
                    </td>
                    <td>
                      {len(`Sheet ${i() + 1} length`, s.length, (length) =>
                        editSheet(i(), { length }),
                      )}
                    </td>
                    <td>
                      {len(`Sheet ${i() + 1} width`, s.width, (width) => editSheet(i(), { width }))}
                    </td>
                    <td>
                      {count(`Sheet ${i() + 1} count`, s.count, (n) =>
                        editSheet(i(), { count: n }),
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        aria-label={`Remove sheet ${i() + 1}`}
                        onClick={() =>
                          commit(
                            { ...stock(), sheets: stock().sheets.filter((_, k) => k !== i()) },
                            "Remove stock sheet",
                          )
                        }
                      >
                        ×
                      </button>
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
          <div class="cd-stock-bar">
            <button type="button" onClick={addBoard}>
              Add board
            </button>
            <button type="button" onClick={addSheet}>
              Add sheet
            </button>
            <button type="button" onClick={addNeeded} disabled={!result().short.length}>
              Add what's needed
            </button>
            <div class="cd-setting">
              <span>Kerf</span>
              {len(
                "Kerf",
                stock().kerf,
                (kerf) => commit({ ...stock(), kerf }, "Change kerf"),
                "thickness",
              )}
            </div>
            <label class="cd-setting">
              <span>Sheets</span>
              <select
                class="prop-select"
                aria-label="Sheet cuts"
                onChange={(e) =>
                  commit(
                    { ...stock(), sheetCuts: e.currentTarget.value as "rip" | "crosscut" },
                    "Change sheet cuts",
                  )
                }
              >
                <option value="rip" selected={(stock().sheetCuts ?? "rip") === "rip"}>
                  Rip first
                </option>
                <option value="crosscut" selected={stock().sheetCuts === "crosscut"}>
                  Crosscut first
                </option>
              </select>
            </label>
          </div>
        </section>
        <section class="cd-diagrams" aria-label="Cutting diagrams">
          <Show
            when={result().layouts.length || result().short.length}
            fallback={<p class="cutlist-empty">No wood or sheet parts are in the cut list yet.</p>}
          >
            <Diagrams result={result()} fmt={fmt} scale={scale()} />
          </Show>
        </section>
      </div>
      <Show when={printing()}>
        <Portal mount={document.body}>
          <div class="cutlist-print">
            <h1>{title()}: cutting diagrams</h1>
            <p>
              {new Date().toLocaleDateString()} · kerf {fmt(stock().kerf)}
            </p>
            <Diagrams
              result={result()}
              fmt={fmt}
              scale={Math.min(scale(), 640 / Math.max(1, ...result().layouts.map((l) => l.length)))}
            />
          </div>
        </Portal>
      </Show>
    </div>
  );
}
