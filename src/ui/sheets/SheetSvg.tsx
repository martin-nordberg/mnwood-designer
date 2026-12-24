/**
 * One drawing sheet as SVG in paper units (design §13.3) [OUT-01, OUT-02]: the border, the views'
 * line work (visible solid, hidden dashed), detail captions, the title block and the parts table.
 * The viewBox is the paper in the model's units, so a 1:1 print is true to scale [OUT-04].
 */

import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";
import type { Model, Sheet, SheetView } from "../../model/types.ts";
import type { ViewLines } from "../../outputs/drawing/hlr.ts";
import { partsTableRows, titleBlockRows } from "../../outputs/sheets/blocks.ts";
import { detailCaption, sheetRegions, viewExtent } from "../../outputs/sheets/layout.ts";

/** Paper → screen helpers: line weights and text sizes in paper units. */
export function paperStyle(units: Model["settings"]["units"]) {
  const k = units === "mm" ? 25.4 : 1;
  return {
    visible: 0.012 * k,
    hidden: 0.008 * k,
    dash: `${0.06 * k} ${0.04 * k}`,
    border: 0.02 * k,
    text: 0.11 * k,
    small: 0.085 * k,
    pad: 0.06 * k,
  };
}

/** A view's transform from view coordinates to paper: [scale, cx, cy, px, py]. */
export function viewTransform(model: Model, v: SheetView) {
  const e = viewExtent(model, v);
  return {
    toPaper: (x: number, y: number): [number, number] => [
      v.position[0] + (x - (e[0] + e[2]) / 2) * v.scale,
      v.position[1] - (y - (e[1] + e[3]) / 2) * v.scale,
    ],
    /** The view's box on paper: x, y, width, height. */
    box: [
      v.position[0] - ((e[2] - e[0]) * v.scale) / 2,
      v.position[1] - ((e[3] - e[1]) * v.scale) / 2,
      (e[2] - e[0]) * v.scale,
      (e[3] - e[1]) * v.scale,
    ] as const,
  };
}

export function SheetSvg(props: {
  model: Model;
  sheet: Sheet;
  index: number;
  count: number;
  lines: (v: SheetView) => ViewLines | undefined;
  selectedView?: string;
  onViewPointerDown?: (v: SheetView, e: PointerEvent) => void;
  /** Extra content in paper units (dimensions, notes). */
  children?: JSX.Element;
  class?: string;
}) {
  const units = () => props.model.settings.units;
  const st = () => paperStyle(units());
  const r = () => sheetRegions(props.sheet, units());
  return (
    <svg
      class={["sheet-svg", props.class ?? ""]}
      viewBox={`0 0 ${r().paper[0]} ${r().paper[1]}`}
      width={`${r().paper[0]}${units() === "mm" ? "mm" : "in"}`}
      height={`${r().paper[1]}${units() === "mm" ? "mm" : "in"}`}
      role="img"
      aria-label={`Sheet ${props.sheet.name}`}
      data-sheet={props.sheet.id}
    >
      <rect
        class="sheet-paper"
        x="0"
        y="0"
        width={r().paper[0]}
        height={r().paper[1]}
        fill="#fff"
      />
      <rect
        x={r().border[0]}
        y={r().border[1]}
        width={r().border[2]}
        height={r().border[3]}
        fill="none"
        stroke="#000"
        stroke-width={st().border}
      />
      <For each={props.sheet.views}>
        {(v) => {
          const t = () => viewTransform(props.model, v);
          const path = (visible: boolean) => {
            const l = props.lines(v);
            if (!l) return "";
            let d = "";
            for (const pl of l.lines) {
              if (pl.visible !== visible) continue;
              for (let i = 0; i + 1 < pl.points.length; i += 2) {
                const [x, y] = t().toPaper(pl.points[i] ?? 0, pl.points[i + 1] ?? 0);
                d += `${i === 0 ? "M" : "L"}${x.toFixed(4)} ${y.toFixed(4)}`;
              }
            }
            return d;
          };
          const caption = () =>
            props.model.definitions[v.scope] && v.source === "front"
              ? detailCaption(props.model, v.scope)
              : undefined;
          return (
            <g
              class={["sheet-view", { selected: props.selectedView === v.id }]}
              data-view={v.id}
              onPointerDown={(e) => props.onViewPointerDown?.(v, e)}
            >
              <rect
                class="sheet-view-hit"
                x={t().box[0]}
                y={t().box[1]}
                width={Math.max(t().box[2], st().text)}
                height={Math.max(t().box[3], st().text)}
                fill="transparent"
              />
              <Show when={!v.hideHidden}>
                <path
                  class="hidden-lines"
                  d={path(false)}
                  fill="none"
                  stroke="#000"
                  stroke-width={st().hidden}
                  stroke-dasharray={st().dash}
                />
              </Show>
              <path
                class="visible-lines"
                d={path(true)}
                fill="none"
                stroke="#000"
                stroke-width={st().visible}
                stroke-linecap="round"
              />
              <Show when={caption()}>
                <text
                  x={t().box[0] + t().box[2] / 2}
                  y={t().box[1] + t().box[3] + st().text * 2.6}
                  font-size={String(st().text)}
                  text-anchor="middle"
                  font-family="sans-serif"
                >
                  {caption()}
                </text>
              </Show>
            </g>
          );
        }}
      </For>
      {props.children}
      <TitleBlock {...props} />
      <Show when={r().partsTable}>{(box) => <PartsTable model={props.model} box={box()} />}</Show>
    </svg>
  );
}

function TitleBlock(props: { model: Model; sheet: Sheet; index: number; count: number }) {
  const units = () => props.model.settings.units;
  const st = () => paperStyle(units());
  const box = () => sheetRegions(props.sheet, units()).titleBlock;
  const rows = () => titleBlockRows(props.model, props.sheet, props.index, props.count);
  const rowH = () => box()[3] / rows().length;
  return (
    <g class="title-block" font-family="sans-serif">
      <rect
        x={box()[0]}
        y={box()[1]}
        width={box()[2]}
        height={box()[3]}
        fill="#fff"
        stroke="#000"
        stroke-width={st().border}
      />
      <For each={rows()}>
        {(row, i) => (
          <>
            <line
              x1={box()[0]}
              x2={box()[0] + box()[2]}
              y1={box()[1] + i() * rowH()}
              y2={box()[1] + i() * rowH()}
              stroke="#000"
              stroke-width={st().hidden}
            />
            <text
              x={box()[0] + st().pad}
              y={box()[1] + (i() + 0.7) * rowH()}
              font-size={String(st().small)}
              fill="#555"
            >
              {row.label}
            </text>
            <text
              x={box()[0] + box()[2] * 0.3}
              y={box()[1] + (i() + 0.7) * rowH()}
              font-size={String(st().small)}
              data-title={row.label}
            >
              {row.value}
            </text>
          </>
        )}
      </For>
    </g>
  );
}

function PartsTable(props: { model: Model; box: [number, number, number, number] }) {
  const st = () => paperStyle(props.model.settings.units);
  const rows = () => partsTableRows(props.model);
  const rowH = () => st().small * 1.8;
  const fit = () => Math.max(0, Math.floor(props.box[3] / rowH()) - 2);
  const shown = () => rows().slice(0, fit());
  const cols = () => {
    const [x, , w] = props.box;
    return [x + st().pad, x + w * 0.1, x + w * 0.5, x + w * 0.58, x + w * 0.85].map((c) => c);
  };
  const cells = (r: {
    label: string;
    name: string;
    qty: string;
    size: string;
    material: string;
  }) => [r.label, r.name, r.qty, r.size, r.material];
  const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
  return (
    <g class="parts-table" font-family="sans-serif" font-size={String(st().small)}>
      <rect
        x={props.box[0]}
        y={props.box[1]}
        width={props.box[2]}
        height={props.box[3]}
        fill="#fff"
        stroke="#000"
        stroke-width={st().border}
      />
      <For each={["", "Part", "Qty", "Size (L × W × T)", "Material"]}>
        {(h, c) => (
          <text x={cols()[c()]} y={props.box[1] + rowH() * 0.75} font-weight="bold">
            {h}
          </text>
        )}
      </For>
      <line
        x1={props.box[0]}
        x2={props.box[0] + props.box[2]}
        y1={props.box[1] + rowH()}
        y2={props.box[1] + rowH()}
        stroke="#000"
        stroke-width={st().hidden}
      />
      <For each={shown()}>
        {(r, i) => (
          <g data-part-row={r.label}>
            <For each={cells(r)}>
              {(text, c) => (
                <text x={cols()[c()]} y={props.box[1] + rowH() * (i() + 1.75)}>
                  {clip(text, c() === 1 ? 24 : c() === 4 ? 14 : 40)}
                </text>
              )}
            </For>
          </g>
        )}
      </For>
      <Show when={rows().length > shown().length}>
        <text x={cols()[0]} y={props.box[1] + rowH() * (shown().length + 1.75)} fill="#555">
          … {rows().length - shown().length} more (see the cut list)
        </text>
      </Show>
    </g>
  );
}
