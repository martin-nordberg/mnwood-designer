/**
 * One drawing sheet as SVG in paper units (design §13.3) [OUT-01, OUT-02]: the border, the views'
 * line work (visible solid, hidden dashed), detail captions, the title block and the parts table.
 * The viewBox is the paper in the model's units, so a 1:1 print is true to scale [OUT-04].
 */

import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";
import { formatForSettings } from "../../model/format.ts";
import type { Model, Sheet, SheetAnnotation, SheetView, Vec2 } from "../../model/types.ts";
import type { ViewLines } from "../../outputs/drawing/hlr.ts";
import { partsTableRows, titleBlockRows } from "../../outputs/sheets/blocks.ts";
import { manualValue, paperDims } from "../../outputs/sheets/dims.ts";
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

/** A view's visible or hidden lines as an SVG path, in paper units. */
export function linePath(
  model: Model,
  v: SheetView,
  l: ViewLines | undefined,
  visible: boolean,
): string {
  if (!l) return "";
  const t = viewTransform(model, v);
  let d = "";
  for (const pl of l.lines) {
    if (pl.visible !== visible) continue;
    for (let i = 0; i + 1 < pl.points.length; i += 2) {
      const [x, y] = t.toPaper(pl.points[i] ?? 0, pl.points[i + 1] ?? 0);
      d += `${i === 0 ? "M" : "L"}${x.toFixed(4)} ${y.toFixed(4)}`;
    }
  }
  return d;
}

export function SheetSvg(props: {
  model: Model;
  sheet: Sheet;
  index: number;
  count: number;
  lines: (v: SheetView) => ViewLines | undefined;
  selectedView?: string;
  onViewPointerDown?: (v: SheetView, e: PointerEvent) => void;
  /** The selected dimension ("view|key") or annotation id. */
  selectedItem?: string;
  onDimPointerDown?: (v: SheetView, key: string, e: PointerEvent) => void;
  onAnnotationPointerDown?: (a: SheetAnnotation, part: "body" | "leader", e: PointerEvent) => void;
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
          const path = (visible: boolean) => linePath(props.model, v, props.lines(v), visible);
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
      <For each={props.sheet.views}>
        {(v) => (
          <g class="sheet-dims" data-dims={v.id}>
            <For each={paperDims(props.model, v)}>
              {(d) => (
                <DimGraphic
                  a={d.a}
                  b={d.b}
                  la={d.la}
                  lb={d.lb}
                  text={d.text}
                  label={d.label}
                  units={units()}
                  selected={props.selectedItem === `${v.id}|${d.key}`}
                  data={d.key}
                  onPointerDown={(e) => props.onDimPointerDown?.(v, d.key, e)}
                />
              )}
            </For>
          </g>
        )}
      </For>
      <For each={props.sheet.annotations ?? []}>
        {(n) => (
          <Annotation
            n={n}
            model={props.model}
            sheet={props.sheet}
            selected={props.selectedItem === n.id}
            onPointerDown={(part, e) => props.onAnnotationPointerDown?.(n, part, e)}
          />
        )}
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

/** A dimension in drafting style: extension lines, a line with arrowheads, readable text. */
export function DimGraphic(props: {
  a: Vec2;
  b: Vec2;
  la: Vec2;
  lb: Vec2;
  text: { x: number; y: number; angle: number };
  label: string;
  units: Model["settings"]["units"];
  selected?: boolean;
  data?: string;
  onPointerDown?: (e: PointerEvent) => void;
}) {
  const st = () => paperStyle(props.units);
  const k = () => (props.units === "mm" ? 25.4 : 1);
  const ext = (from: Vec2, to: Vec2) => {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-9) return "";
    const gap = 0.04 * k();
    const over = 0.06 * k();
    const ux = dx / len;
    const uy = dy / len;
    return `M${from[0] + ux * gap} ${from[1] + uy * gap}L${to[0] + ux * over} ${to[1] + uy * over}`;
  };
  const arrow = (tip: Vec2, from: Vec2) => {
    const dx = tip[0] - from[0];
    const dy = tip[1] - from[1];
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const l = 0.09 * k();
    const w = 0.03 * k();
    return `M${tip[0]} ${tip[1]}L${tip[0] - ux * l - uy * w} ${tip[1] - uy * l + ux * w}L${tip[0] - ux * l + uy * w} ${tip[1] - uy * l - ux * w}Z`;
  };
  return (
    <g
      class={["sheet-dim", { selected: props.selected ?? false }]}
      data-dim={props.data}
      onPointerDown={(e) => props.onPointerDown?.(e)}
    >
      <path
        d={`${ext(props.a, props.la)}${ext(props.b, props.lb)}`}
        stroke="#000"
        stroke-width={st().hidden}
        fill="none"
      />
      <path
        d={`M${props.la[0]} ${props.la[1]}L${props.lb[0]} ${props.lb[1]}`}
        stroke="#000"
        stroke-width={st().hidden}
      />
      <path
        class="dim-arrow"
        d={`${arrow(props.la, props.lb)}${arrow(props.lb, props.la)}`}
        fill="#000"
        stroke="none"
      />
      <text
        x={props.text.x}
        y={props.text.y}
        font-size={String(st().text)}
        font-family="sans-serif"
        text-anchor="middle"
        transform={`rotate(${props.text.angle} ${props.text.x} ${props.text.y})`}
      >
        {props.label}
      </text>
    </g>
  );
}

/** A manual dimension or a note [DIM-11, DIM-12]. */
function Annotation(props: {
  n: SheetAnnotation;
  model: Model;
  sheet: Sheet;
  selected: boolean;
  onPointerDown: (part: "body" | "leader", e: PointerEvent) => void;
}) {
  const units = () => props.model.settings.units;
  const st = () => paperStyle(units());
  return (
    <Show
      when={props.n.kind === "dim" ? props.n : undefined}
      fallback={(() => {
        const n = props.n as Extract<SheetAnnotation, { kind: "note" }>;
        const lines = () => n.text.split("\n");
        return (
          <g
            class={["sheet-note", { selected: props.selected }]}
            data-note={n.id}
            font-family="sans-serif"
            font-size={String(st().text)}
          >
            <Show when={n.leader}>
              {(tip) => (
                <g onPointerDown={(e) => props.onPointerDown("leader", e)} class="note-leader">
                  <path
                    d={`M${n.at[0]} ${n.at[1] - st().text * 0.35}L${tip()[0]} ${tip()[1]}`}
                    stroke="#000"
                    stroke-width={st().hidden}
                  />
                  <circle cx={tip()[0]} cy={tip()[1]} r={st().text * 0.22} fill="#000" />
                </g>
              )}
            </Show>
            <text x={n.at[0]} y={n.at[1]} onPointerDown={(e) => props.onPointerDown("body", e)}>
              <For each={lines()}>
                {(line, i) => (
                  <tspan x={n.at[0]} dy={i() === 0 ? "0" : String(st().text * 1.3)}>
                    {line || " "}
                  </tspan>
                )}
              </For>
            </text>
          </g>
        );
      })()}
    >
      {(d) => {
        const view = () => props.sheet.views.find((v) => v.id === d().view);
        const geo = () => {
          const v = view();
          const o = v?.position ?? [0, 0];
          const a: Vec2 = [o[0] + d().a[0], o[1] + d().a[1]];
          const b: Vec2 = [o[0] + d().b[0], o[1] + d().b[1]];
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
          const n: Vec2 = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
          const la: Vec2 = [a[0] + n[0] * d().offset, a[1] + n[1] * d().offset];
          const lb: Vec2 = [b[0] + n[0] * d().offset, b[1] + n[1] * d().offset];
          let angle = (Math.atan2(lb[1] - la[1], lb[0] - la[0]) * 180) / Math.PI;
          if (angle > 90.001) angle -= 180;
          if (angle <= -90.001) angle += 180;
          const r = (angle * Math.PI) / 180;
          const s = st().text * 0.45;
          return {
            a,
            b,
            la,
            lb,
            text: {
              x: (la[0] + lb[0]) / 2 + Math.sin(r) * s,
              y: (la[1] + lb[1]) / 2 - Math.cos(r) * s,
              angle,
            },
            label: formatForSettings(
              manualValue(d().a, d().b, v?.scale ?? 1),
              props.model.settings,
            ),
          };
        };
        return (
          <DimGraphic
            {...geo()}
            units={units()}
            selected={props.selected}
            data={d().id}
            onPointerDown={(e) => props.onPointerDown("body", e)}
          />
        );
      }}
    </Show>
  );
}
