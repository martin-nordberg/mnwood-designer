/**
 * Print and PDF (design §13.3) [OUT-04]: the chosen sheets, one per page at each sheet's paper
 * size, or one view as a 1:1 template tiled over several pages with overlap marks. Pages are
 * SVGs sized in inches or millimeters, so they print true to scale at 100%; the browser's print
 * dialog also saves to PDF.
 */

import { type JSX, render } from "@solidjs/web";
import { For, Show } from "solid-js";
import type { Model, Sheet, SheetView, Vec2 } from "../../model/types.ts";
import type { ViewLines } from "../../outputs/drawing/hlr.ts";
import { paperDims } from "../../outputs/sheets/dims.ts";
import { scaleLabel, sheetsOf, viewExtent } from "../../outputs/sheets/layout.ts";
import { paperSize } from "../../outputs/sheets/paper.ts";
import { tileLayout } from "../../outputs/sheets/tiles.ts";
import type { LineWork } from "./lineWork.ts";
import { DimGraphic, linePath, paperStyle, SheetSvg } from "./SheetSvg.tsx";

const ROOT_ID = "print-root";

/** Mount pages in the print root, sized per page, and open the print dialog. */
function mount(
  pages: { size: Vec2; body: () => JSX.Element }[],
  units: Model["settings"]["units"],
) {
  document.getElementById(ROOT_ID)?.remove();
  document.getElementById(`${ROOT_ID}-style`)?.remove();
  const u = units === "mm" ? "mm" : "in";
  const style = document.createElement("style");
  style.id = `${ROOT_ID}-style`;
  const sizes = [...new Set(pages.map((p) => `${p.size[0]}x${p.size[1]}`))];
  style.textContent = sizes
    .map((s, i) => {
      const [w, h] = s.split("x");
      return `@page p${i} { size: ${w}${u} ${h}${u}; margin: 0; }`;
    })
    .join("\n");
  document.head.append(style);
  const root = document.createElement("div");
  root.id = ROOT_ID;
  document.body.append(root);
  const dispose = render(
    () => (
      <For each={pages}>
        {(p) => (
          <div
            class="print-page"
            style={{ page: `p${sizes.indexOf(`${p.size[0]}x${p.size[1]}`)}` }}
          >
            {p.body()}
          </div>
        )}
      </For>
    ),
    root,
  );
  const cleanup = () => {
    dispose();
    root.remove();
    style.remove();
    window.removeEventListener("afterprint", cleanup);
  };
  window.addEventListener("afterprint", cleanup);
  window.print();
}

/** Print sheets, each at its own paper size. Waits for every view's line work first. */
export async function printSheets(model: Model, sheets: readonly Sheet[], lines: LineWork) {
  const all = sheetsOf(model);
  const loaded = new Map<SheetView, ViewLines>();
  await Promise.all(
    sheets.flatMap((s) => s.views.map(async (v) => loaded.set(v, await lines.load(model, v)))),
  );
  mount(
    sheets.map((s) => ({
      size: paperSize(s, model.settings.units),
      body: () => (
        <SheetSvg
          model={model}
          sheet={s}
          index={Math.max(
            0,
            all.findIndex((x) => x.id === s.id),
          )}
          count={all.length}
          lines={(v) => loaded.get(v)}
        />
      ),
    })),
    model.settings.units,
  );
}

/** A view at 1:1 with its dimensions: the content and its size, from (0, 0). */
export function templateContent(model: Model, view: SheetView) {
  const v0: SheetView = { ...view, scale: 1, position: [0, 0] };
  const e = viewExtent(model, v0);
  const w = e[2] - e[0];
  const h = e[3] - e[1];
  let box = [-w / 2, -h / 2, w / 2, h / 2];
  const text = paperStyle(model.settings.units).text;
  for (const d of paperDims(model, v0))
    for (const [x, y] of [d.la, d.lb, [d.text.x, d.text.y] as Vec2])
      box = [
        Math.min(box[0] ?? 0, x - text),
        Math.min(box[1] ?? 0, y - text),
        Math.max(box[2] ?? 0, x + text),
        Math.max(box[3] ?? 0, y + text),
      ];
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = box;
  const v: SheetView = { ...v0, position: [-x0, -y0] };
  return { view: v, size: [x1 - x0, y1 - y0] as Vec2 };
}

/** Print one view at 1:1, tiled over pages of the sheet's paper [OUT-04]. */
export async function printTemplate(model: Model, sheet: Sheet, view: SheetView, lines: LineWork) {
  const units = model.settings.units;
  const k = units === "mm" ? 25.4 : 1;
  const { view: v, size } = templateContent(model, view);
  const l = await lines.load(model, view);
  const paper = paperSize(sheet, units);
  const margin = 0.25 * k;
  const overlap = 0.5 * k;
  const layout = tileLayout(size[0], size[1], paper[0], paper[1], margin, overlap);
  const st = paperStyle(units);
  const dims = paperDims(model, v);
  const [px, py] = layout.printable;
  mount(
    layout.tiles.map((t) => ({
      size: paper,
      body: () => (
        <svg
          class="template-page"
          viewBox={`0 0 ${paper[0]} ${paper[1]}`}
          width={`${paper[0]}${units === "mm" ? "mm" : "in"}`}
          height={`${paper[1]}${units === "mm" ? "mm" : "in"}`}
          data-tile={t.label}
          role="img"
          aria-label={`Template page ${t.label}`}
        >
          <defs>
            <clipPath id={`clip-${t.label}`}>
              <rect x={margin} y={margin} width={px} height={py} />
            </clipPath>
          </defs>
          <rect x="0" y="0" width={paper[0]} height={paper[1]} fill="#fff" />
          {/* The overlap strips: shaded where the next page covers this one. */}
          <Show when={t.col < layout.cols - 1}>
            <rect x={margin + px - overlap} y={margin} width={overlap} height={py} fill="#e8e8e8" />
          </Show>
          <Show when={t.row < layout.rows - 1}>
            <rect x={margin} y={margin + py - overlap} width={px} height={overlap} fill="#e8e8e8" />
          </Show>
          <g clip-path={`url(#clip-${t.label})`}>
            <g transform={`translate(${margin - t.window[0]} ${margin - t.window[1]})`}>
              <Show when={!v.hideHidden}>
                <path
                  d={linePath(model, v, l, false)}
                  fill="none"
                  stroke="#000"
                  stroke-width={st.hidden}
                  stroke-dasharray={st.dash}
                />
              </Show>
              <path
                d={linePath(model, v, l, true)}
                fill="none"
                stroke="#000"
                stroke-width={st.visible}
              />
              <For each={dims}>{(d) => <DimGraphic {...d} units={units} />}</For>
            </g>
          </g>
          {/* Overlap marks: line up this edge with the previous page's dashed line. */}
          <Show when={t.col > 0}>
            <line
              x1={margin + overlap}
              x2={margin + overlap}
              y1={margin}
              y2={margin + py}
              stroke="#000"
              stroke-width={st.hidden}
              stroke-dasharray={st.dash}
            />
          </Show>
          <Show when={t.row > 0}>
            <line
              x1={margin}
              x2={margin + px}
              y1={margin + overlap}
              y2={margin + overlap}
              stroke="#000"
              stroke-width={st.hidden}
              stroke-dasharray={st.dash}
            />
          </Show>
          <rect
            x={margin}
            y={margin}
            width={px}
            height={py}
            fill="none"
            stroke="#999"
            stroke-width={st.hidden}
          />
          <text
            x={margin + st.pad}
            y={paper[1] - margin * 0.3}
            font-size={String(st.small)}
            font-family="sans-serif"
          >
            {`${t.label} · row ${t.row + 1} of ${layout.rows}, column ${t.col + 1} of ${layout.cols} · ${scaleLabel(1)}: print at 100%, no scaling`}
          </text>
          <Show when={t.row === 0 && t.col === 0}>
            <g class="scale-check" font-family="sans-serif" font-size={String(st.small)}>
              <rect
                x={margin + st.pad}
                y={margin + st.pad}
                width={k}
                height={k}
                fill="#fff"
                stroke="#000"
                stroke-width={st.visible}
              />
              <text x={margin + st.pad * 2} y={margin + st.pad + k / 2}>
                {units === "mm" ? "25.4 mm" : "1 in"}
              </text>
            </g>
          </Show>
        </svg>
      ),
    })),
    units,
  );
}
