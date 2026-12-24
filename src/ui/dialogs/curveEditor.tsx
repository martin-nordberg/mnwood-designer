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
import type { Curve2D, CurveSeg, InstId, ShapingOpId, Vec2 } from "../../model/types.ts";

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

export async function editArc(session: Session, inst: InstId, opId: ShapingOpId): Promise<boolean> {
  const { store, dialogs } = session;
  const m0 = store.current();
  const def = m0.definitions[m0.instances[inst]?.defId ?? ""];
  const op0 = def?.shaping.find((o) => o.id === opId);
  if (!def || op0?.type !== "arc") return false;
  const face = op0.face;
  const [L, W] = bodySize(def);
  const units = m0.settings.units;
  const q = units === "in" ? 1 / 16 : 1;
  const chord = units === "in" ? 0.01 : 0.25;
  const fmt = (v: number) => formatForSettings(v, m0.settings);
  const margin = Math.max(L, W) * 0.06;
  const scale = (VIEW_W - 2) / (L + 2 * margin);
  const viewH = (W + 2 * margin) * scale;
  // Curve (x along, y depth) → SVG: the face at the bottom for W-, at the top for W+.
  const sx = (x: number) => (x + margin) * scale;
  const sy = (y: number) => (face === "W-" ? W - y + margin : y + margin) * scale;
  const fromSvg = (px: number, py: number): Vec2 => {
    const x = px / scale - margin;
    const yy = py / scale - margin;
    return [x, face === "W-" ? W - yy : yy];
  };

  const curve0 = op0.curve;
  const defId = def.id;
  let latest = structuredClone(curve0) as Curve2D;
  let ok = true;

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
      const r = store.preview(updateShaping, { def: defId, op: opId, changes: { curve: c } });
      ok = r.ok;
      setProblem(r.ok ? undefined : r.error);
    };

    const snap = (p: Vec2, i: number, free: boolean): Vec2 => {
      if (free) return p;
      let [x, y] = p.map((v) => Math.round(v / q) * q) as Vec2;
      const end = i === 0 || i === curveHandles(latest).length - 1;
      if (end && Math.abs(y) <= (units === "in" ? 0.125 : 3)) y = 0;
      x = Math.min(Math.max(x, 0), L);
      y = Math.min(Math.max(y, 0), W * 0.98);
      return [x, y];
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
      const r = parseLength(text, units, parameterValues(store.current()));
      if (!r.ok) return void setProblem(r.message);
      const p = [...(curveHandles(latest)[i] ?? [0, 0])] as Vec2;
      p[axis] = r.value;
      apply(moveHandle(latest, i, p));
    };

    return (
      <div class="curve-editor">
        <svg
          ref={(el: SVGSVGElement) => {
            svg = el;
          }}
          role="img"
          aria-label="Curve on the part's face"
          viewBox={`0 0 ${VIEW_W} ${viewH}`}
          width={VIEW_W}
          height={viewH}
          onPointerMove={(e) => {
            if (dragging === undefined) return;
            apply(moveHandle(latest, dragging, snap(toLocal(e), dragging, e.altKey)));
          }}
          onPointerUp={() => {
            dragging = undefined;
          }}
        >
          <rect
            class="curve-part"
            x={sx(0)}
            y={Math.min(sy(0), sy(W))}
            width={L * scale}
            height={W * scale}
          />
          <line class="curve-face" x1={sx(0)} x2={sx(L)} y1={sy(0)} y2={sy(0)} />
          <polygon
            class="curve-cut"
            points={[
              ...flattenCurve(curve(), chord),
              [curveHandles(curve()).at(-1)?.[0] ?? 0, 0] as Vec2,
              [curve().start[0], 0] as Vec2,
            ]
              .map((p) => `${sx(p[0])},${sy(p[1])}`)
              .join(" ")}
          />
          <polyline
            class="curve-path"
            points={flattenCurve(curve(), chord)
              .map((p) => `${sx(p[0])},${sy(p[1])}`)
              .join(" ")}
          />
          <For each={curveHandles(curve())}>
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
                    ArrowUp: [0, face === "W-" ? -step : step],
                    ArrowDown: [0, face === "W-" ? step : -step],
                  };
                  const by = d[e.key];
                  setSelected(i());
                  if (by) {
                    e.preventDefault();
                    const p0 = curveHandles(latest)[i()] ?? [0, 0];
                    apply(moveHandle(latest, i(), [p0[0] + by[0], Math.max(0, p0[1] + by[1])]));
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
                  apply(moveHandle(latest, i(), snap(toLocal(e), i(), e.altKey)));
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
        <Show when={selected()}>
          {(i) => {
            const p = () => curveHandles(curve())[i()] ?? [0, 0];
            return (
              <div class="curve-point">
                <span>Point {i() + 1}</span>
                <label>
                  Along
                  <input
                    type="text"
                    class="prop-text"
                    aria-label="Along the length"
                    value={fmt(p()[0])}
                    onChange={(e) => typed(i(), 0, e.currentTarget.value)}
                  />
                </label>
                <label>
                  Depth
                  <input
                    type="text"
                    class="prop-text"
                    aria-label="Depth into the part"
                    value={fmt(p()[1])}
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
    title: "Edit curve",
    message:
      "Drag the points (Alt: no snapping), or select one and type where it goes. The part shows the change as you go.",
    wide: true,
    body: () => <Body />,
    buttons: [
      { label: "OK", value: "ok", primary: true },
      { label: "Cancel", value: "cancel" },
    ],
    dismissValue: "cancel",
  });
  const changed = JSON.stringify(latest) !== JSON.stringify(op0.curve);
  if (answer === "ok" && ok && changed) {
    store.commit();
    return true;
  }
  store.cancel();
  return false;
}
