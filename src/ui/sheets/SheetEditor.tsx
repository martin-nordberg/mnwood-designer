/**
 * The drawing-sheet editor (design §12.2 `SheetEditor`) [OUT-01, OUT-02]: the sheet list, a live
 * preview where views are dragged into place, and the sheet's and the selected view's settings.
 * Every change is one undo step; the first one stores the default sheet set in the model.
 */

import { createMemo, createSignal, For, onCleanup, Show, untrack, useContext } from "solid-js";
import { SessionContext } from "../../app/session.ts";
import {
  addAnnotation,
  addSheet,
  addView,
  removeAnnotation,
  removeSheet,
  removeView,
  resetSheets,
  updateAnnotation,
  updateSheet,
  updateView,
} from "../../commands/sheetCommands.ts";
import type { Sheet, SheetAnnotation, SheetView, Vec2, ViewId } from "../../model/types.ts";
import { paperDims } from "../../outputs/sheets/dims.ts";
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
import { sourceExplode } from "../../outputs/sheets/source.ts";
import { useEdit } from "../properties/fields.tsx";
import { saveVector, sheetFile, viewFile } from "./exporting.ts";
import { createLineWork } from "./lineWork.ts";
import { printSheets, printTemplate } from "./print.tsx";
import { SheetSvg, viewTransform } from "./SheetSvg.tsx";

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
  /** 0 is kept for a saved view (it would bring its own explode back), else dropped. */
  const explodeValue = (x: number) =>
    x > 0 || model().savedViews[view()?.source ?? ""] ? x : undefined;
  const setView = (changes: Partial<Omit<SheetView, "id">>, preview = false) => {
    const s = sheet();
    const v = view();
    if (s && v)
      (preview ? edit.preview : edit.run)(updateView, { sheet: s.id, view: v.id, changes });
  };

  // Drag a view on the paper: screen pixels → paper units through the SVG's matrix.
  const startDrag = (v: SheetView, e: PointerEvent) => {
    if (tool() !== "select") return;
    setItem(undefined);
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
  // ---- Dimensions and notes [DIM-11, DIM-12] ----------------------------------------------
  const [tool, setTool] = createSignal<"select" | "dim" | "note">("select");
  const [item, setItem] = createSignal<string>();
  const [pending, setPending] = createSignal<{ view: string; a: Vec2 }>();
  const inch = (x: number) => (units() === "mm" ? x * 25.4 : x);
  const annotation = (): SheetAnnotation | undefined =>
    sheet()?.annotations?.find((a) => a.id === item());

  /** Paper coordinates of a pointer event, through the sheet SVG's screen matrix. */
  const paperPoint = (e: PointerEvent): Vec2 | undefined => {
    const svg = (e.target as Element | null)?.closest("svg");
    const ctm = svg?.getScreenCTM()?.inverse();
    if (!ctm) return undefined;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm);
    return [p.x, p.y];
  };

  /** Drag in paper units: each move previews; release commits the last change as one step. */
  const drag = (e: PointerEvent, onMove: (d: Vec2) => (() => void) | undefined) => {
    const p0 = paperPoint(e);
    if (!p0 || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const svg = (e.target as Element).closest("svg");
    let commit: (() => void) | undefined;
    const move = (ev: PointerEvent) => {
      const ctm = svg?.getScreenCTM()?.inverse();
      if (!ctm) return;
      const p = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(ctm);
      commit = onMove([p.x - p0[0], p.y - p0[1]]);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      commit?.();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const onDim = (v: SheetView, key: string, e: PointerEvent) => {
    const s = sheet();
    if (!s || tool() !== "select") return;
    setViewId(v.id);
    setItem(`${v.id}|${key}`);
    const d = paperDims(model(), v).find((x) => x.key === key);
    if (!d) return;
    // Moves along the dimension's normal: away from or toward the geometry.
    let n: Vec2 = [-(d.b[1] - d.a[1]), d.b[0] - d.a[0]];
    const off: Vec2 = [d.la[0] - d.a[0], d.la[1] - d.a[1]];
    if (Math.hypot(...off) > 1e-9) n = off;
    const nl = Math.hypot(...n) || 1;
    const start = v.dimOverrides[key]?.offset?.[0] ?? 0;
    drag(e, ([dx, dy]) => {
      const t = start + (dx * n[0] + dy * n[1]) / nl;
      const args = {
        sheet: s.id,
        view: v.id,
        changes: { dimOverrides: { ...v.dimOverrides, [key]: { offset: [t, 0] as Vec2 } } },
      };
      edit.preview(updateView, args);
      return () => edit.run(updateView, args);
    });
  };

  const onAnnotation = (a: SheetAnnotation, part: "body" | "leader", e: PointerEvent) => {
    const s = sheet();
    if (!s || tool() !== "select") return;
    setItem(a.id);
    drag(e, ([dx, dy]) => {
      let changes: Parameters<typeof updateAnnotation.apply>[1]["changes"];
      if (a.kind === "note")
        changes =
          part === "leader" && a.leader
            ? { leader: [a.leader[0] + dx, a.leader[1] + dy] }
            : { at: [a.at[0] + dx, a.at[1] + dy] };
      else {
        const len = Math.hypot(a.b[0] - a.a[0], a.b[1] - a.a[1]) || 1;
        const n: Vec2 = [-(a.b[1] - a.a[1]) / len, (a.b[0] - a.a[0]) / len];
        changes = { offset: a.offset + dx * n[0] + dy * n[1] };
      }
      const args = { sheet: s.id, id: a.id, changes };
      edit.preview(updateAnnotation, args);
      return () => edit.run(updateAnnotation, args);
    });
  };

  /** Snap a paper point to the nearest end of a line in a view, within 0.1″. */
  const snap = (v: SheetView, p: Vec2): Vec2 => {
    const l = lines(model(), v);
    const t = viewTransform(model(), v);
    let best: Vec2 = p;
    let bestD = inch(0.1);
    for (const pl of l?.lines ?? [])
      for (let i = 0; i + 1 < pl.points.length; i += 2) {
        const q = t.toPaper(pl.points[i] ?? 0, pl.points[i + 1] ?? 0);
        const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (d < bestD) {
          bestD = d;
          best = q;
        }
      }
    return best;
  };

  /** Placing: a dimension takes two points in one view; a note one point anywhere. */
  const onPaper = (e: PointerEvent) => {
    const s = sheet();
    const p = paperPoint(e);
    if (!s || !p || tool() === "select" || e.button !== 0) return;
    e.preventDefault();
    if (tool() === "note") {
      const id = newId("n");
      edit.run(addAnnotation, {
        sheet: s.id,
        annotation: { id, kind: "note", at: p, text: "Note" },
      });
      setItem(id);
      setTool("select");
      return;
    }
    const pad = inch(0.1);
    const v = s.views.find((x) => {
      const [bx, by, bw, bh] = viewTransform(model(), x).box;
      return p[0] >= bx - pad && p[0] <= bx + bw + pad && p[1] >= by - pad && p[1] <= by + bh + pad;
    });
    if (!v) return;
    const q = snap(v, p);
    const rel: Vec2 = [q[0] - v.position[0], q[1] - v.position[1]];
    const first = pending();
    if (!first || first.view !== v.id) {
      setPending({ view: v.id, a: rel });
      return;
    }
    if (Math.hypot(rel[0] - first.a[0], rel[1] - first.a[1]) < 1e-6) return;
    const id = newId("d");
    edit.run(addAnnotation, {
      sheet: s.id,
      annotation: { id, kind: "dim", view: v.id, a: first.a, b: rel, offset: inch(0.3) },
    });
    setPending(undefined);
    setItem(id);
    setTool("select");
  };

  const deleteItem = () => {
    const s = sheet();
    const it = item();
    if (!s || !it) return;
    if (it.includes("|")) {
      const [vid, key] = it.split("|") as [string, string];
      const v = s.views.find((x) => x.id === vid);
      if (v)
        edit.run(updateView, {
          sheet: s.id,
          view: vid,
          changes: { dimOverrides: { ...v.dimOverrides, [key]: { deleted: true } } },
        });
    } else edit.run(removeAnnotation, { sheet: s.id, id: it });
    setItem(undefined);
  };
  const onKey = (e: KeyboardEvent) => {
    if (
      (e.key === "Delete" || e.key === "Backspace") &&
      item() &&
      !(e.target instanceof HTMLInputElement) &&
      !(e.target instanceof HTMLTextAreaElement)
    ) {
      e.preventDefault();
      e.stopPropagation();
      deleteItem();
    } else if (e.key === "Escape" && tool() !== "select") {
      e.preventDefault();
      e.stopPropagation();
      setTool("select");
      setPending(undefined);
    }
  };

  window.addEventListener("keydown", onKey, true);
  onCleanup(() => window.removeEventListener("keydown", onKey, true));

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
          <button
            type="button"
            disabled={!sheet()}
            onClick={() => {
              const s = sheet();
              if (s)
                void printSheets(model(), [s], lines).catch((e: Error) =>
                  session.ui.notify(e.message, "error"),
                );
            }}
          >
            Print sheet…
          </button>
          <button
            type="button"
            disabled={!sheets().length}
            onClick={() =>
              void printSheets(model(), sheets(), lines).catch((e: Error) =>
                session.ui.notify(e.message, "error"),
              )
            }
          >
            Print all sheets…
          </button>
          <For each={["svg", "dxf"] as const}>
            {(format) => (
              <button
                type="button"
                disabled={!sheet()}
                onClick={() => {
                  const s = sheet();
                  if (s)
                    void saveVector(session, `${model().meta.title} ${s.name}`, format, () =>
                      sheetFile(model(), s, lines, format),
                    );
                }}
              >
                Export sheet as {format.toUpperCase()}…
              </button>
            )}
          </For>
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
            <div class={["sheet-frame", { placing: tool() !== "select" }]} onPointerDown={onPaper}>
              <SheetSvg
                model={model()}
                sheet={s()}
                index={index()}
                count={sheets().length}
                lines={(v) => lines(model(), v)}
                selectedView={viewId()}
                onViewPointerDown={startDrag}
                selectedItem={item()}
                onDimPointerDown={onDim}
                onAnnotationPointerDown={onAnnotation}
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
              <h3>Annotate</h3>
              <div class="sheet-tools" role="toolbar" aria-label="Annotate">
                <button
                  type="button"
                  aria-pressed={tool() === "dim" ? "true" : "false"}
                  onClick={() => {
                    setTool(tool() === "dim" ? "select" : "dim");
                    setPending(undefined);
                  }}
                >
                  Dimension
                </button>
                <button
                  type="button"
                  aria-pressed={tool() === "note" ? "true" : "false"}
                  onClick={() => setTool(tool() === "note" ? "select" : "note")}
                >
                  Note
                </button>
              </div>
              <p class="paint-note" aria-live="polite">
                {tool() === "dim"
                  ? pending()
                    ? "Click the second point in the same view."
                    : "Click the first point in a view; it snaps to line ends."
                  : tool() === "note"
                    ? "Click where the note goes."
                    : item()
                      ? "Drag to move it; Delete removes it."
                      : "Click a dimension or note to select it."}
              </p>
              <Show
                when={
                  annotation()?.kind === "note"
                    ? (annotation() as Extract<SheetAnnotation, { kind: "note" }>)
                    : undefined
                }
              >
                {(n) => (
                  <div class="sheet-view-props">
                    <For each={[item()]}>
                      {() => (
                        <textarea
                          aria-label="Note text"
                          rows={3}
                          ref={(el) => {
                            el.value = untrack(() => n().text);
                          }}
                          onChange={(e) => {
                            const s2 = sheet();
                            if (s2)
                              edit.run(updateAnnotation, {
                                sheet: s2.id,
                                id: n().id,
                                changes: { text: e.currentTarget.value },
                              });
                          }}
                        />
                      )}
                    </For>
                    <label class="prop-check">
                      <input
                        type="checkbox"
                        checked={!!n().leader}
                        onChange={(e) => {
                          const s2 = sheet();
                          if (s2)
                            edit.run(updateAnnotation, {
                              sheet: s2.id,
                              id: n().id,
                              changes: {
                                leader: e.currentTarget.checked
                                  ? [n().at[0] - inch(0.6), n().at[1] - inch(0.5)]
                                  : undefined,
                              },
                            });
                        }}
                      />
                      Leader
                    </label>
                  </div>
                )}
              </Show>
              <Show when={item()}>
                <button type="button" class="danger" onClick={deleteItem}>
                  Delete {item()?.includes("|") ? "dimension" : "annotation"}
                </button>
              </Show>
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
                        onChange={(e) =>
                          setView({ source: e.currentTarget.value as SheetSource | ViewId })
                        }
                      >
                        <For each={SOURCES}>
                          {(o) => (
                            <option value={o.value} selected={o.value === v().source}>
                              {o.label}
                            </option>
                          )}
                        </For>
                        {/* Saved views [VIEW-08]: their direction, parts shown and explode. */}
                        <Show when={Object.keys(model().savedViews).length}>
                          <optgroup label="Saved views">
                            <For each={Object.values(model().savedViews)}>
                              {(s) => (
                                <option value={s.id} selected={s.id === v().source}>
                                  {s.name}
                                </option>
                              )}
                            </For>
                          </optgroup>
                        </Show>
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
                    <div class="pref-row">
                      <span>Exploded</span>
                      {/* Re-made per view and source: a saved view brings its own explode. */}
                      <For each={[`${viewId()}|${v().source}`]}>
                        {() => (
                          <input
                            type="range"
                            aria-label="View explode"
                            min="0"
                            max="1.5"
                            step="0.05"
                            ref={(el) => {
                              el.value = String(untrack(() => sourceExplode(model(), v()) ?? 0));
                            }}
                            onInput={(e) => {
                              const x = Number(e.currentTarget.value);
                              setView({ explode: explodeValue(x) }, true);
                            }}
                            onChange={(e) => {
                              const x = Number(e.currentTarget.value);
                              setView({ explode: explodeValue(x) });
                            }}
                          />
                        )}
                      </For>
                    </div>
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
                      disabled={!Object.keys(v().dimOverrides).length}
                      title="Bring back deleted dimensions and their automatic placement"
                      onClick={() => {
                        const s2 = sheet();
                        if (s2)
                          edit.run(updateView, {
                            sheet: s2.id,
                            view: v().id,
                            changes: { dimOverrides: {} },
                          });
                      }}
                    >
                      Restore auto dimensions
                    </button>
                    <button
                      type="button"
                      title="Print this view full size, over as many pages as it takes"
                      onClick={() => {
                        const s2 = sheet();
                        if (s2)
                          void printTemplate(model(), s2, v(), lines).catch((e: Error) =>
                            session.ui.notify(e.message, "error"),
                          );
                      }}
                    >
                      Print at 1:1…
                    </button>
                    <For each={["svg", "dxf"] as const}>
                      {(format) => (
                        <button
                          type="button"
                          title="The view full size, for templates and outlines"
                          onClick={() =>
                            void saveVector(
                              session,
                              `${model().meta.title} ${v().source} 1-1`,
                              format,
                              () => viewFile(model(), v(), lines, format),
                            )
                          }
                        >
                          Export at 1:1 as {format.toUpperCase()}…
                        </button>
                      )}
                    </For>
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
