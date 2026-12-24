/**
 * The drawing-sheet editor (design §12.2 `SheetEditor`) [OUT-01, OUT-02]: the sheet list, a live
 * preview where views are dragged into place, and the sheet's and the selected view's settings.
 * Every change is one undo step; the first one stores the default sheet set in the model.
 */

import { createMemo, createSignal, For, Show, untrack, useContext } from "solid-js";
import { SessionContext } from "../../app/session.ts";
import {
  addSheet,
  addView,
  removeSheet,
  removeView,
  resetSheets,
  updateSheet,
  updateView,
} from "../../commands/sheetCommands.ts";
import type { Sheet, SheetView, Vec2 } from "../../model/types.ts";
import {
  fitScale,
  type SheetSource,
  STANDARD_SCALES,
  scaleLabel,
  sheetRegions,
  sheetsOf,
  viewExtent,
} from "../../outputs/sheets/layout.ts";
import { defaultPaper, PAPERS } from "../../outputs/sheets/paper.ts";
import { useEdit } from "../properties/fields.tsx";
import { createLineWork } from "./lineWork.ts";
import { SheetSvg } from "./SheetSvg.tsx";

const SOURCES: { value: SheetSource; label: string }[] = [
  { value: "front", label: "Front" },
  { value: "back", label: "Back" },
  { value: "left", label: "Left" },
  { value: "right", label: "Right" },
  { value: "top", label: "Top" },
  { value: "bottom", label: "Bottom" },
  { value: "iso", label: "Iso" },
];

const newId = (p: string) =>
  `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export function SheetEditor() {
  const session = useContext(SessionContext);
  const { store } = session;
  const edit = useEdit();
  const lines = createLineWork(session);
  const model = () => store.model();
  const sheets = createMemo(() => sheetsOf(model()));
  const [sheetId, setSheetId] = createSignal(untrack(() => sheets()[0]?.id ?? ""));
  const sheet = (): Sheet | undefined => sheets().find((s) => s.id === sheetId()) ?? sheets()[0];
  const index = () =>
    Math.max(
      0,
      sheets().findIndex((s) => s.id === sheet()?.id),
    );
  const [viewId, setViewId] = createSignal<string>();
  const view = (): SheetView | undefined => sheet()?.views.find((v) => v.id === viewId());
  const units = () => model().settings.units;

  const setSheet = (changes: Parameters<typeof updateSheet.apply>[1]["changes"]) => {
    const s = sheet();
    if (s) edit.run(updateSheet, { sheet: s.id, changes });
  };
  const setView = (changes: Partial<Omit<SheetView, "id">>, preview = false) => {
    const s = sheet();
    const v = view();
    if (s && v)
      (preview ? edit.preview : edit.run)(updateView, { sheet: s.id, view: v.id, changes });
  };

  // Drag a view on the paper: screen pixels → paper units through the SVG's matrix.
  const startDrag = (v: SheetView, e: PointerEvent) => {
    const s = sheet();
    const svgEl = (e.currentTarget as SVGElement | null)?.ownerSVGElement;
    if (!s || !svgEl || e.button !== 0) return;
    e.preventDefault();
    setViewId(v.id);
    const ctm = svgEl.getScreenCTM()?.inverse();
    if (!ctm) return;
    const toPaper = (x: number, y: number) => new DOMPoint(x, y).matrixTransform(ctm);
    const p0 = toPaper(e.clientX, e.clientY);
    const start = v.position;
    let moved = false;
    const move = (ev: PointerEvent) => {
      const p = toPaper(ev.clientX, ev.clientY);
      const pos: Vec2 = [start[0] + p.x - p0.x, start[1] + p.y - p0.y];
      if (!moved && Math.hypot(p.x - p0.x, p.y - p0.y) < 0.02 * (units() === "mm" ? 25.4 : 1))
        return;
      moved = true;
      edit.preview(updateView, { sheet: s.id, view: v.id, changes: { position: pos } });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (moved) {
        const cur = sheetsOf(store.current())
          .find((x) => x.id === s.id)
          ?.views.find((x) => x.id === v.id);
        if (cur)
          edit.run(updateView, { sheet: s.id, view: v.id, changes: { position: cur.position } });
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const addNewSheet = () => {
    const id = newId("s");
    edit.run(addSheet, {
      sheet: {
        id,
        name: `Sheet ${sheets().length + 1}`,
        paper: defaultPaper(units()),
        orientation: "landscape",
        titleBlock: {},
        views: [],
      },
    });
    setSheetId(id);
  };
  const addNewView = () => {
    const s = sheet();
    if (!s) return;
    const [ax, ay, aw, ah] = sheetRegions(s, units()).area;
    const base = { source: "front" as const, scope: "model" };
    const e = viewExtent(model(), base);
    const scale = fitScale(e[2] - e[0], e[3] - e[1], aw * 0.5, ah * 0.5, units());
    const id = newId("v");
    edit.run(addView, {
      sheet: s.id,
      view: { id, ...base, scale, position: [ax + aw / 2, ay + ah / 2], dimOverrides: {} },
    });
    setViewId(id);
  };

  const scopes = () => [
    { value: "model", label: "Whole model" },
    ...Object.values(model().assemblies).map((a) => ({
      value: a.id,
      label: `Assembly: ${a.name}`,
    })),
    ...Object.values(model().definitions)
      .filter((d) => Object.values(model().instances).some((i) => i.defId === d.id))
      .map((d) => {
        const inst = Object.values(model().instances).find((i) => i.defId === d.id);
        return { value: d.id, label: `Part: ${inst?.name ?? d.id}` };
      }),
  ];

  return (
    <div class="sheet-editor">
      <aside class="sheet-list" aria-label="Sheets">
        <ul>
          <For each={sheets()}>
            {(s, i) => (
              <li>
                <button
                  type="button"
                  class={{ current: s.id === sheet()?.id }}
                  aria-current={s.id === sheet()?.id ? "true" : "false"}
                  onClick={() => {
                    setSheetId(s.id);
                    setViewId(undefined);
                  }}
                >
                  {i() + 1}. {s.name}
                </button>
              </li>
            )}
          </For>
        </ul>
        <div class="sheet-list-buttons">
          <button type="button" onClick={addNewSheet}>
            Add sheet
          </button>
          <button
            type="button"
            class="danger"
            disabled={!sheet()}
            onClick={() => {
              const s = sheet();
              if (s) edit.run(removeSheet, { sheet: s.id });
              setSheetId(sheets()[0]?.id ?? "");
            }}
          >
            Delete sheet
          </button>
          <button
            type="button"
            disabled={model().sheets === null}
            title="Back to the default sheets, which follow the model"
            onClick={() => {
              edit.run(resetSheets, {});
              setSheetId(sheets()[0]?.id ?? "");
            }}
          >
            Reset to defaults
          </button>
        </div>
        <Show when={model().sheets === null}>
          <p class="paint-note">Default sheets: they follow the model until you change them.</p>
        </Show>
      </aside>
      <div class="sheet-preview">
        <Show
          when={sheet()}
          fallback={<p class="prop-empty">No sheets: add parts to the model first.</p>}
        >
          {(s) => (
            <div class="sheet-frame">
              <SheetSvg
                model={model()}
                sheet={s()}
                index={index()}
                count={sheets().length}
                lines={(v) => lines(model(), v)}
                selectedView={viewId()}
                onViewPointerDown={startDrag}
              />
            </div>
          )}
        </Show>
      </div>
      <aside class="sheet-props">
        <Show when={sheet()}>
          {(s) => (
            <>
              <h3>Sheet</h3>
              <label class="pref-row">
                <span>Name</span>
                <input
                  type="text"
                  aria-label="Sheet name"
                  value={s().name}
                  onChange={(e) => setSheet({ name: e.currentTarget.value.trim() || s().name })}
                />
              </label>
              <label class="pref-row">
                <span>Paper</span>
                <select
                  aria-label="Paper"
                  onChange={(e) => setSheet({ paper: e.currentTarget.value })}
                >
                  <For each={PAPERS}>
                    {(p) => (
                      <option value={p.id} selected={p.id === s().paper}>
                        {p.label}
                      </option>
                    )}
                  </For>
                </select>
              </label>
              <label class="pref-row">
                <span>Orientation</span>
                <select
                  aria-label="Orientation"
                  onChange={(e) =>
                    setSheet({ orientation: e.currentTarget.value as Sheet["orientation"] })
                  }
                >
                  <option value="landscape" selected={s().orientation === "landscape"}>
                    Landscape
                  </option>
                  <option value="portrait" selected={s().orientation === "portrait"}>
                    Portrait
                  </option>
                </select>
              </label>
              <label class="prop-check">
                <input
                  type="checkbox"
                  checked={!!s().partsTable}
                  onChange={(e) => setSheet({ partsTable: e.currentTarget.checked })}
                />
                Parts table
              </label>
              <For
                each={
                  [
                    ["project", "Project"],
                    ["drawnBy", "Drawn by"],
                    ["date", "Date"],
                  ] as const
                }
              >
                {([key, label]) => (
                  <label class="pref-row">
                    <span>{label}</span>
                    <input
                      type="text"
                      aria-label={`Title block ${label}`}
                      placeholder={
                        key === "project" ? model().meta.title : key === "date" ? "Today" : ""
                      }
                      value={s().titleBlock[key] ?? ""}
                      onChange={(e) =>
                        setSheet({
                          titleBlock: { ...s().titleBlock, [key]: e.currentTarget.value },
                        })
                      }
                    />
                  </label>
                )}
              </For>
              <h3>Views</h3>
              <button type="button" onClick={addNewView}>
                Add view
              </button>
              <Show
                when={view()}
                fallback={<p class="paint-note">Click a view to edit it; drag to move it.</p>}
              >
                {(v) => (
                  <div class="sheet-view-props">
                    <label class="pref-row">
                      <span>View</span>
                      <select
                        aria-label="View direction"
                        onChange={(e) => setView({ source: e.currentTarget.value as SheetSource })}
                      >
                        <For each={SOURCES}>
                          {(o) => (
                            <option value={o.value} selected={o.value === v().source}>
                              {o.label}
                            </option>
                          )}
                        </For>
                      </select>
                    </label>
                    <label class="pref-row">
                      <span>Scale</span>
                      <select
                        aria-label="View scale"
                        onChange={(e) => setView({ scale: Number(e.currentTarget.value) })}
                      >
                        <For each={STANDARD_SCALES[units()]}>
                          {(sc) => (
                            <option value={String(sc)} selected={Math.abs(sc - v().scale) < 1e-9}>
                              {scaleLabel(sc)}
                            </option>
                          )}
                        </For>
                      </select>
                    </label>
                    <label class="pref-row">
                      <span>Shows</span>
                      <select
                        aria-label="View scope"
                        onChange={(e) => setView({ scope: e.currentTarget.value })}
                      >
                        <For each={scopes()}>
                          {(o) => (
                            <option value={o.value} selected={o.value === v().scope}>
                              {o.label}
                            </option>
                          )}
                        </For>
                      </select>
                    </label>
                    <label class="prop-check">
                      <input
                        type="checkbox"
                        checked={!v().hideHidden}
                        onChange={(e) =>
                          setView({ hideHidden: e.currentTarget.checked ? undefined : true })
                        }
                      />
                      Hidden lines (dashed)
                    </label>
                    <button
                      type="button"
                      class="danger"
                      onClick={() => {
                        const s2 = sheet();
                        if (s2) edit.run(removeView, { sheet: s2.id, view: v().id });
                        setViewId(undefined);
                      }}
                    >
                      Delete view
                    </button>
                  </div>
                )}
              </Show>
            </>
          )}
        </Show>
      </aside>
    </div>
  );
}
