/**
 * Automatic dimensions in the standard views (design §13.1) [DIM-01, DIM-02, DIM-04, DIM-10,
 * DIM-13]: extension lines, a dimension line with arrows and the value in the model's format,
 * at a constant text size, stacked so they don't overlap. Hidden in iso and free views.
 */

import { Portal } from "@solidjs/web";
import {
  createMemo,
  createSignal,
  For,
  onCleanup,
  onSettled,
  Show,
  untrack,
  useContext,
} from "solid-js";
import { SessionContext } from "../../app/session.ts";
import { setDimOverride } from "../../commands/dimCommands.ts";
import {
  type AutoDim,
  autoDimensions,
  dimPoints,
  isStandardView,
  stackRows,
} from "../../dims/auto.ts";
import { drivenCommand } from "../../dims/drive.ts";
import { formatForSettings } from "../../model/format.ts";
import { parseLength } from "../../model/parse.ts";
import type { InstId, Model, StandardViewName } from "../../model/types.ts";
import { type Projection, project, screenDirection } from "../../render/projection.ts";
import { OverlayText } from "./overlays.tsx";

const FIRST_ROW_PX = 18;
const ARROW_PX = 7;

/**
 * The screen room a standard view's dimensions take beyond the model (px): their rows, the
 * outermost one's text included. A fit leaves this much round the model.
 */
export function dimensionsPadPx(
  model: Model,
  view: StandardViewName,
  isolated?: ReadonlySet<InstId>,
): number {
  const overrides = model.dimensions.overrides;
  const dims = autoDimensions(model, view, isolated).filter((d) => !overrides[d.key]?.deleted);
  if (!dims.some((d) => d.side !== 0)) return 0;
  const size = model.settings.dimTextSize;
  const rows = Math.max(0, ...stackRows(dims).values());
  // A row's spacing, and the text beyond the last line.
  return FIRST_ROW_PX + rows * size * 1.5 + size * 1.5;
}

export interface DimGeometry {
  dim: AutoDim;
  a: { x: number; y: number };
  b: { x: number; y: number };
  /** The dimension line's ends. */
  la: { x: number; y: number };
  lb: { x: number; y: number };
  text: { x: number; y: number; angle: number };
  /** Screen unit vectors: away from the geometry, and along the line. */
  n: { x: number; y: number };
  u: { x: number; y: number };
}

/** Screen geometry of a dimension in a viewport. */
export function layoutDim(
  proj: Projection,
  dim: AutoDim,
  row: number,
  size: number,
  extra = 0,
  slide = 0,
): DimGeometry {
  const view = proj.kind as StandardViewName;
  const [pa, pb] = dimPoints(dim, view);
  const a = project(proj, pa.x, pa.y, pa.z);
  const b = project(proj, pb.x, pb.y, pb.z);
  // The line is stacked out from the baseline (the assembly's edge for a part's size).
  const [qa, qb] = dimPoints(dim, view, true);
  const ba = project(proj, qa.x, qa.y, qa.z);
  const bb = project(proj, qb.x, qb.y, qb.z);
  const across: [number, number, number] = [0, 0, 0];
  across[dim.acrossAxis] = dim.side || 1;
  const n = screenDirection(proj, across);
  const off = dim.side === 0 ? extra : FIRST_ROW_PX + row * size * 1.5 + extra;
  const la = { x: ba.x + n.x * off, y: ba.y + n.y * off };
  const lb = { x: bb.x + n.x * off, y: bb.y + n.y * off };
  const angle = (Math.atan2(lb.y - la.y, lb.x - la.x) * 180) / Math.PI;
  // Text sits on the outer side of the line; a gap's text sits on the line's upper side.
  const r = (angle * Math.PI) / 180;
  const up =
    Math.cos(r) >= 0 ? { x: Math.sin(r), y: -Math.cos(r) } : { x: -Math.sin(r), y: Math.cos(r) };
  const tn = dim.side === 0 ? up : n;
  const len = Math.hypot(lb.x - la.x, lb.y - la.y) || 1;
  const u = { x: (lb.x - la.x) / len, y: (lb.y - la.y) / len };
  return {
    dim,
    a,
    b,
    la,
    lb,
    text: {
      x: (la.x + lb.x) / 2 + tn.x * size * 0.7 + u.x * slide,
      y: (la.y + lb.y) / 2 + tn.y * size * 0.7 + u.y * slide,
      angle,
    },
    n,
    u,
  };
}

function arrow(tip: { x: number; y: number }, from: { x: number; y: number }): string {
  const dx = from.x - tip.x;
  const dy = from.y - tip.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const w = ARROW_PX * 0.35;
  return `M${tip.x},${tip.y} L${tip.x + ux * ARROW_PX - uy * w},${tip.y + uy * ARROW_PX + ux * w} L${tip.x + ux * ARROW_PX + uy * w},${tip.y + uy * ARROW_PX - ux * w} Z`;
}

export function Dimensions(props: { proj: Projection }) {
  const { store, ui } = useContext(SessionContext);
  // A memo: the projection is a new object every camera frame, and the dimensions below must
  // only be recomputed when the view itself changes, not as it pans, zooms or orbits [NFR-01].
  const view = createMemo(() =>
    isStandardView(props.proj.kind) ? (props.proj.kind as StandardViewName) : undefined,
  );
  // Unchanged dimensions keep their objects, so their elements survive edits (and drags).
  let previous = new Map<string, { json: string; dim: AutoDim }>();
  const dims = createMemo(() => {
    const v = view();
    if (!v || !ui.dimensionsVisible() || ui.explode() > 0) return [];
    const m = store.model();
    const overrides = m.dimensions.overrides;
    const next = new Map<string, { json: string; dim: AutoDim }>();
    const list = autoDimensions(m, v, ui.isolated())
      .filter((d) => !overrides[d.key]?.deleted)
      .map((d) => {
        const json = JSON.stringify(d);
        const old = previous.get(d.key);
        const dim = old && old.json === json ? old.dim : d;
        next.set(d.key, { json, dim });
        return dim;
      });
    previous = next;
    return list;
  });
  const size = () => store.model().settings.dimTextSize;
  // Short neighbours' labels mustn't collide: each counts as at least a label wide, in model
  // units at this zoom. The zoom is rounded to a power of two so rows don't restack on every
  // wheel step.
  const labelUnits = createMemo(() => {
    const upp = props.proj.unitsPerPx;
    return size() * 3.2 * 2 ** Math.ceil(Math.log2(upp > 0 ? upp : 1));
  });
  const rows = createMemo(() => stackRows(dims(), labelUnits()));
  const label = (d: AutoDim) =>
    `${d.prefix ?? ""}${formatForSettings(d.value, store.model().settings)}`;
  const offsetOf = (key: string) => store.model().dimensions.overrides[key]?.offset ?? [0, 0];
  const geometry = (d: AutoDim) => {
    const [perp, along] = offsetOf(d.key);
    const upp = props.proj.unitsPerPx;
    return layoutDim(props.proj, d, rows().get(d.key) ?? 0, size(), perp / upp, along / upp);
  };

  // Click selects a dimension; Delete removes it (it stays deleted until restored) [DIM-07].
  const [selected, setSelected] = createSignal<string | undefined>(undefined, { ownedWrite: true });
  let drag:
    | {
        key: string;
        x: number;
        y: number;
        perp: number;
        along: number;
        n: { x: number; y: number };
        u: { x: number; y: number };
        moved: boolean;
      }
    | undefined;

  let layer: SVGGElement | undefined;

  /** The dimension whose text is under a client point, unless a tool's handle is there too. */
  const dimAt = (x: number, y: number): AutoDim | undefined => {
    if (!layer?.isConnected) return undefined;
    const near = (el: Element, pad: number) => {
      const r = el.getBoundingClientRect();
      return x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
    };
    const svg = layer.ownerSVGElement;
    if ([...(svg?.querySelectorAll("[data-handle]") ?? [])].some((h) => near(h, 4)))
      return undefined;
    const hit = [...layer.querySelectorAll(".dim-text")].find((t) => near(t, 2));
    const key = hit?.closest("[data-dim]")?.getAttribute("data-dim");
    return key ? dims().find((d) => d.key === key) : undefined;
  };

  const onDown = (d: AutoDim, e: PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const g = geometry(d);
    const [perp, along] = offsetOf(d.key);
    drag = { key: d.key, x: e.clientX, y: e.clientY, perp, along, n: g.n, u: g.u, moved: false };
    // Follow the pointer anywhere until it's released.
    const up = () => {
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
      onUp();
    };
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
  };
  const onMove = (e: PointerEvent) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    if (!drag.moved) store.beginPreview();
    drag.moved = true;
    const upp = props.proj.unitsPerPx;
    const perp = drag.perp + (dx * drag.n.x + dy * drag.n.y) * upp;
    const along = drag.along + (dx * drag.u.x + dy * drag.u.y) * upp;
    // Placement is remembered relative to the part, in model units [DIM-03].
    const r = (v: number) => Math.round(v * 1e4) / 1e4 + 0;
    store.preview(setDimOverride, { key: drag.key, override: { offset: [r(perp), r(along)] } });
  };
  // Double-click a dimension to type its value [DIM-09].
  const [editing, setEditing] = createSignal<string | undefined>(undefined, { ownedWrite: true });
  const [editError, setEditError] = createSignal<string | undefined>(undefined, {
    ownedWrite: true,
  });
  let lastClick = { key: "", time: 0 };
  const onUp = () => {
    if (!drag) return;
    if (drag.moved) store.commit();
    else {
      const now = performance.now();
      if (lastClick.key === drag.key && now - lastClick.time < 450) {
        setEditError(undefined);
        setEditing(drag.key);
        lastClick = { key: "", time: 0 };
      } else lastClick = { key: drag.key, time: now };
      setSelected(drag.key);
    }
    drag = undefined;
  };
  const applyEdit = (d: AutoDim, text: string) => {
    const parsed = parseLength(text.trim(), store.current().settings.units);
    if (!parsed.ok) return setEditError(parsed.message);
    const r = drivenCommand(store.current(), d, parsed.value);
    if (!r.ok) return setEditError(r.message);
    const done = store.dispatch(r.command, r.args);
    if (!done.ok) return setEditError(done.error);
    setEditing(undefined);
  };

  onSettled(() => {
    const key = (e: KeyboardEvent) => {
      const k = selected();
      if (!k || editing()) return;
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        e.stopPropagation();
        store.dispatch(setDimOverride, { key: k, override: { deleted: true } });
        setSelected(undefined);
      } else if (e.key === "Escape") {
        e.stopPropagation();
        setSelected(undefined);
      }
    };
    // The labels take no pointer events (wheel zoom and handles work through them): a press on
    // one is claimed here, before the viewport sees it.
    const away = (e: PointerEvent) => {
      if (editing() && !(e.target as Element | null)?.closest?.(".dim-editor"))
        setEditing(undefined);
      else if (editing()) return;
      const d = e.button === 0 && !e.shiftKey ? dimAt(e.clientX, e.clientY) : undefined;
      if (d) onDown(d, e);
      else setSelected(undefined);
    };
    window.addEventListener("keydown", key, true);
    window.addEventListener("pointerdown", away, true);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("pointerdown", away, true);
    };
  });
  onCleanup(() => {
    if (drag?.moved) store.cancel();
  });

  return (
    <Show when={dims().length}>
      <g
        class="dimensions"
        ref={(el) => {
          layer = el;
        }}
      >
        <For each={dims()}>
          {(d) => {
            const g = () => geometry(d);
            return (
              <g
                class={["dim", `dim-${d.kind}`, { selected: selected() === d.key }]}
                data-dim={d.key}
              >
                <Show when={d.side !== 0}>
                  <line class="dim-ext" x1={g().a.x} y1={g().a.y} x2={g().la.x} y2={g().la.y} />
                  <line class="dim-ext" x1={g().b.x} y1={g().b.y} x2={g().lb.x} y2={g().lb.y} />
                </Show>
                <line class="dim-line" x1={g().la.x} y1={g().la.y} x2={g().lb.x} y2={g().lb.y} />
                <path class="dim-arrow" d={`${arrow(g().la, g().lb)} ${arrow(g().lb, g().la)}`} />
                <OverlayText
                  x={g().text.x}
                  y={g().text.y}
                  angle={g().text.angle}
                  size={size()}
                  class="dim-text"
                >
                  {label(d)}
                </OverlayText>
                <Show when={editing() === d.key && layer?.ownerSVGElement?.parentElement}>
                  {(frame) => (
                    // HTML over the viewport, outside the aria-hidden overlay.
                    <Portal mount={frame()}>
                      <div
                        class="dim-editor"
                        style={{ left: `${g().text.x - 60}px`, top: `${g().text.y - 13}px` }}
                      >
                        <input
                          class={["dim-input", { invalid: !!editError() }]}
                          aria-label="Dimension value"
                          aria-invalid={editError() ? "true" : "false"}
                          ref={(el) => {
                            // Set once: a reactive value would undo the typing when the model
                            // signal fires.
                            el.value = untrack(() => label(d)).replace(/^⌀/, "");
                            queueMicrotask(() => el.select());
                          }}
                          onInput={() => setEditError(undefined)}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === "Enter") applyEdit(d, e.currentTarget.value);
                            else if (e.key === "Escape") setEditing(undefined);
                          }}
                        />
                        <Show when={editError()}>
                          <div class="dim-error" role="alert">
                            {editError()}
                          </div>
                        </Show>
                      </div>
                    </Portal>
                  )}
                </Show>
              </g>
            );
          }}
        </For>
      </g>
    </Show>
  );
}
