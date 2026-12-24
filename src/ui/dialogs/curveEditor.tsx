/**
 * The curve editor [PART-05, SHAPE-07]: the part's face drawn flat with the curve on it. Drag a
 * point to move it (it snaps to 1/16″ or 1 mm, and the ends snap onto the face; Alt drags
 * freely), nudge it with the arrow keys, or select it and type where it goes. Each segment is a 3-point arc, a fair curve
 * through its points, or straight. The part previews in the views; OK keeps the change as one
 * undo step, Cancel puts it back.
 */

import { createSignal, For, Show } from "solid-js";
import type { Session } from "../../app/session.ts";
import { updateShaping } from "../../commands/partCommands.ts";
import {
  convertSeg,
  curveHandles,
  flattenCurve,
  moveHandle,
} from "../../geometry/curves/curves.ts";
import { formatForSettings } from "../../model/format.ts";
import { parameterValues } from "../../model/parameters.ts";
import { parseLength } from "../../model/parse.ts";
import { bodySize } from "../../model/transforms.ts";
import type { Curve2D, CurveSeg, InstId, ShapingOpId, Units, Vec2 } from "../../model/types.ts";

const VIEW_W = 560;
const SEG_LABELS: Record<CurveSeg["kind"], string> = {
  arc: "3-point arc",
  fair: "Fair curve",
  line: "Straight",
};

/** The segment and the place in it that handle `i` belongs to. */
function handleOwner(curve: Curve2D, i: number): { seg: number; via?: number } | undefined {
  let k = 1;
  for (let s = 0; s < curve.segs.length; s++) {
    const seg = curve.segs[s] as CurveSeg;
    const n = seg.kind === "arc" ? 1 : seg.kind === "fair" ? seg.via.length : 0;
    if (i >= k && i < k + n) return { seg: s, via: i - k };
    k += n;
    if (i === k) return { seg: s };
    k++;
  }
  return undefined;
}

/** A fair segment with one more point, in the middle of its widest gap. */
function addPoint(curve: Curve2D, s: number): Curve2D {
  const c = structuredClone(curve) as Curve2D;
  const seg = c.segs[s];
  if (seg?.kind !== "fair") return c;
  const from = s === 0 ? c.start : (c.segs[s - 1] as CurveSeg).to;
  const pts = [from, ...seg.via, seg.to];
  let best = 0;
  let gap = -1;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i] as Vec2;
    const b = pts[i + 1] as Vec2;
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (d > gap) {
      gap = d;
      best = i;
    }
  }
  const a = pts[best] as Vec2;
  const b = pts[best + 1] as Vec2;
  seg.via.splice(best, 0, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
  return c;
}

/** What the editor edits: a curve in an area, drawn with what it makes. */
export interface CurveEditSpec {
  title: string;
  message: string;
  /** The area the curve lives in, in its own units: x 0..width, y 0..height. */
  width: number;
  height: number;
  /** y grows upward in the drawing (otherwise downward). */
  yUp: boolean;
  /** The fill is what's kept (an outline), not the waste: the area round it is drawn empty. */
  keepInside?: boolean;
  /** Stretch y so a long, thin area is drawn at least a third as tall as it is wide. */
  exaggerate?: boolean;
  curve: Curve2D;
  /** The shaded area the curve makes: polygons in curve coordinates. */
  fill(curve: Curve2D, chord: number): Vec2[][];
  /** A line to draw for reference (the face the arc is cut from, the turning's axis). */
  guide?: [Vec2, Vec2];
  /** The last point is the first (a closed outline): it's not drawn, and moves with the first. */
  closed?: boolean;
  /** Labels for the point fields, and the arrow keys' direction for y. */
  labels: [string, string];
  /** Snap and keep a dragged point in bounds; `end` for the curve's ends. */
  clamp(p: Vec2, end: boolean): Vec2;
  /** Show the change on the part; an error keeps OK from taking it. */
  preview(curve: Curve2D): { ok: true } | { ok: false; error: string };
  /** Display a coordinate (curve units) as text, and read one back. */
  format(v: number, axis: 0 | 1): string;
  parse(text: string, axis: 0 | 1): { ok: true; value: number } | { ok: false; message: string };
  units: Units;
}

/**
 * Edit a curve in a dialog, previewing on the part. Resolves to the new curve when OK was
 * pressed and it changed (the store's preview is committed), otherwise undefined.
 */
export async function editCurve(
  session: Session,
  spec: CurveEditSpec,
): Promise<Curve2D | undefined> {
  const { store, dialogs } = session;
  const W = spec.height;
  const L = spec.width;
  const units = spec.units;
  const q = units === "in" ? 1 / 16 : 1;
  const chord = Math.max(L, W) / 400;
  // ys: how much taller y is drawn than x (1 unless exaggerated).
  const ys = spec.exaggerate ? Math.max(1, L / 3 / Math.max(W, 1e-9)) : 1;
  const margin = Math.max(L, W * ys) * 0.06;
  const scale = (VIEW_W - 2) / (L + 2 * margin);
  const viewH = (W * ys + 2 * margin) * scale;
  const sx = (x: number) => (x + margin) * scale;
  const sy = (y: number) => (spec.yUp ? (W - y) * ys + margin : y * ys + margin) * scale;
  const fromSvg = (px: number, py: number): Vec2 => {
    const x = px / scale - margin;
    const yy = (py / scale - margin) / ys;
    return [x, spec.yUp ? W - yy : yy];
  };
  const curve0 = spec.curve;
  let latest = structuredClone(curve0) as Curve2D;
  let ok = true;
  const lastIndex = (c: Curve2D) => curveHandles(c).length - 1;
  /** Move a handle; on a closed outline the first and last move together. */
  const move = (c: Curve2D, i: number, p: Vec2) => {
    let next = moveHandle(c, i, p);
    if (spec.closed && i === 0) next = moveHandle(next, lastIndex(next), p);
    return next;
  };

  function Body() {
    const [curve, setCurve] = createSignal<Curve2D>(structuredClone(curve0), {
      ownedWrite: true,
    });
    const [selected, setSelected] = createSignal<number | undefined>(undefined, {
      ownedWrite: true,
    });
    const [problem, setProblem] = createSignal<string | undefined>(undefined, { ownedWrite: true });

    const apply = (c: Curve2D) => {
      latest = c;
      setCurve(c);
      const r = spec.preview(c);
      ok = r.ok;
      setProblem(r.ok ? undefined : r.error);
    };

    const snap = (p: Vec2, i: number, free: boolean): Vec2 => {
      if (free) return p;
      const rounded = p.map((v) => Math.round(v / q) * q) as Vec2;
      const end = !spec.closed && (i === 0 || i === lastIndex(latest));
      return spec.clamp(rounded, end);
    };

    let svg: SVGSVGElement | undefined;
    const toLocal = (e: PointerEvent): Vec2 => {
      const r = svg?.getBoundingClientRect();
      if (!r) return [0, 0];
      return fromSvg(
        ((e.clientX - r.left) * VIEW_W) / r.width,
        ((e.clientY - r.top) * viewH) / r.height,
      );
    };
    let dragging: number | undefined;

    const segFrom = (c: Curve2D, s: number) => (s === 0 ? c.start : (c.segs[s - 1] as CurveSeg).to);
    const setSegKind = (s: number, kind: CurveSeg["kind"]) => {
      const c = structuredClone(latest) as Curve2D;
      const seg = c.segs[s];
      if (!seg) return;
      c.segs[s] = convertSeg(seg, segFrom(c, s), kind);
      setSelected(undefined);
      apply(c);
    };
    const removePoint = (i: number) => {
      const own = handleOwner(latest, i);
      const c = structuredClone(latest) as Curve2D;
      const seg = own && c.segs[own.seg];
      if (seg?.kind !== "fair" || own?.via === undefined || seg.via.length < 2) return;
      seg.via.splice(own.via, 1);
      setSelected(undefined);
      apply(c);
    };
    const typed = (i: number, axis: 0 | 1, text: string) => {
      const r = spec.parse(text, axis);
      if (!r.ok) return void setProblem(r.message);
      const p = [...(curveHandles(latest)[i] ?? [0, 0])] as Vec2;
      p[axis] = r.value;
      apply(move(latest, i, p));
    };
    const handles = () => {
      const all = curveHandles(curve());
      return spec.closed ? all.slice(0, -1) : all;
    };

    return (
      <div class="curve-editor">
        <svg
          ref={(el: SVGSVGElement) => {
            svg = el;
          }}
          role="img"
          aria-label="Curve on the part"
          viewBox={`0 0 ${VIEW_W} ${viewH}`}
          width={VIEW_W}
          height={viewH}
          onPointerMove={(e) => {
            if (dragging === undefined) return;
            apply(move(latest, dragging, snap(toLocal(e), dragging, e.altKey)));
          }}
          onPointerUp={() => {
            dragging = undefined;
          }}
        >
          <rect
            class={spec.keepInside ? "curve-waste" : "curve-part"}
            x={sx(0)}
            y={Math.min(sy(0), sy(W))}
            width={L * scale}
            height={W * ys * scale}
          />
          <Show when={spec.guide}>
            {(g) => (
              <line
                class="curve-face"
                x1={sx(g()[0][0])}
                x2={sx(g()[1][0])}
                y1={sy(g()[0][1])}
                y2={sy(g()[1][1])}
              />
            )}
          </Show>
          <For each={spec.fill(curve(), chord)}>
            {(poly) => (
              <polygon
                class={spec.keepInside ? "curve-keep" : "curve-cut"}
                points={poly.map((p) => `${sx(p[0])},${sy(p[1])}`).join(" ")}
              />
            )}
          </For>
          <polyline
            class="curve-path"
            points={flattenCurve(curve(), chord)
              .map((p) => `${sx(p[0])},${sy(p[1])}`)
              .join(" ")}
          />
          <For each={handles()}>
            {(p, i) => (
              // biome-ignore lint/a11y/useSemanticElements: an SVG handle can't be a <button>
              <circle
                class={["curve-handle", { selected: selected() === i() }]}
                role="button"
                tabindex="0"
                onKeyDown={(e) => {
                  const step = (e.shiftKey ? 4 : 1) * q;
                  const d: Record<string, Vec2> = {
                    ArrowLeft: [-step, 0],
                    ArrowRight: [step, 0],
                    ArrowUp: [0, spec.yUp ? step : -step],
                    ArrowDown: [0, spec.yUp ? -step : step],
                  };
                  const by = d[e.key];
                  setSelected(i());
                  if (by) {
                    e.preventDefault();
                    const p0 = curveHandles(latest)[i()] ?? [0, 0];
                    apply(move(latest, i(), [p0[0] + by[0], Math.max(0, p0[1] + by[1])]));
                  } else if (e.key === "Delete" || e.key === "Backspace") removePoint(i());
                }}
                aria-label={`Point ${i() + 1}`}
                cx={sx(p[0])}
                cy={sy(p[1])}
                r={6}
                onPointerDown={(e) => {
                  e.preventDefault();
                  (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
                  dragging = i();
                  setSelected(i());
                }}
                onPointerMove={(e) => {
                  if (dragging !== i()) return;
                  apply(move(latest, i(), snap(toLocal(e), i(), e.altKey)));
                }}
                onPointerUp={() => {
                  dragging = undefined;
                }}
                onClick={() => setSelected(i())}
              />
            )}
          </For>
        </svg>
        <For each={curve().segs}>
          {(seg, s) => (
            <div class="curve-seg">
              <span>Segment {s() + 1}</span>
              <select
                class="prop-select"
                aria-label={`Segment ${s() + 1} shape`}
                onChange={(e) => setSegKind(s(), e.currentTarget.value as CurveSeg["kind"])}
              >
                <For each={["arc", "fair", "line"] as const}>
                  {(k) => (
                    <option value={k} selected={seg.kind === k}>
                      {SEG_LABELS[k]}
                    </option>
                  )}
                </For>
              </select>
              <Show when={seg.kind === "fair"}>
                <button type="button" onClick={() => apply(addPoint(latest, s()))}>
                  Add a point
                </button>
              </Show>
            </div>
          )}
        </For>
        {/* Point 1 is index 0: test for undefined, not truthiness. */}
        <Show when={selected() !== undefined ? { at: selected() as number } : undefined}>
          {(sel) => {
            const i = () => sel().at;
            const p = () => curveHandles(curve())[i()] ?? [0, 0];
            return (
              <div class="curve-point">
                <span>Point {i() + 1}</span>
                <label>
                  {spec.labels[0]}
                  <input
                    type="text"
                    class="prop-text"
                    aria-label={spec.labels[0]}
                    value={spec.format(p()[0], 0)}
                    onChange={(e) => typed(i(), 0, e.currentTarget.value)}
                  />
                </label>
                <label>
                  {spec.labels[1]}
                  <input
                    type="text"
                    class="prop-text"
                    aria-label={spec.labels[1]}
                    value={spec.format(p()[1], 1)}
                    onChange={(e) => typed(i(), 1, e.currentTarget.value)}
                  />
                </label>
                <Show
                  when={
                    handleOwner(curve(), i())?.via !== undefined &&
                    curve().segs[handleOwner(curve(), i())?.seg ?? 0]?.kind === "fair"
                  }
                >
                  <button type="button" onClick={() => removePoint(i())}>
                    Remove point
                  </button>
                </Show>
              </div>
            );
          }}
        </Show>
        <Show when={problem()}>
          {(e) => (
            <p class="prop-problem" role="alert">
              {e()}
            </p>
          )}
        </Show>
      </div>
    );
  }

  store.beginPreview();
  const answer = await dialogs.ask({
    title: spec.title,
    message: spec.message,
    wide: true,
    body: () => <Body />,
    buttons: [
      { label: "OK", value: "ok", primary: true },
      { label: "Cancel", value: "cancel" },
    ],
    dismissValue: "cancel",
  });
  const changed = JSON.stringify(latest) !== JSON.stringify(curve0);
  if (answer === "ok" && ok && changed) {
    store.commit();
    return latest;
  }
  store.cancel();
  return undefined;
}

/** A length field's text and back, in the model's units. */
function lengthIo(session: Session) {
  const m = session.store.current();
  return {
    format: (v: number) => formatForSettings(v, m.settings),
    parse: (text: string) => {
      const r = parseLength(text, m.settings.units, parameterValues(session.store.current()));
      return r.ok
        ? { ok: true as const, value: r.value }
        : { ok: false as const, message: r.message };
    },
  };
}

/** The arc cut from an edge face [SHAPE-07]. */
export async function editArc(session: Session, inst: InstId, opId: ShapingOpId): Promise<boolean> {
  const { store } = session;
  const m0 = store.current();
  const def = m0.definitions[m0.instances[inst]?.defId ?? ""];
  const op0 = def?.shaping.find((o) => o.id === opId);
  if (!def || op0?.type !== "arc") return false;
  const [L, W] = bodySize(def);
  const units = m0.settings.units;
  const io = lengthIo(session);
  const r = await editCurve(session, {
    title: "Edit curve",
    message:
      "Drag the points (Alt: no snapping), or select one and type where it goes. The part shows the change as you go.",
    width: L,
    height: W,
    // The face at the bottom for W-, at the top for W+.
    yUp: op0.face === "W-",
    curve: op0.curve,
    guide: [
      [0, 0],
      [L, 0],
    ],
    fill: (c, chord) => [
      [
        ...flattenCurve(c, chord),
        [curveHandles(c).at(-1)?.[0] ?? 0, 0] as Vec2,
        [c.start[0], 0] as Vec2,
      ],
    ],
    labels: ["Along the length", "Depth into the part"],
    clamp: ([x, y], end) => {
      const y0 = end && Math.abs(y) <= (units === "in" ? 0.125 : 3) ? 0 : y;
      return [Math.min(Math.max(x, 0), L), Math.min(Math.max(y0, 0), W * 0.98)];
    },
    preview: (curve) => store.preview(updateShaping, { def: def.id, op: opId, changes: { curve } }),
    format: (v) => io.format(v),
    parse: (t) => io.parse(t),
    units,
  });
  return r !== undefined;
}
