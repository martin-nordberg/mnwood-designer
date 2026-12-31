/**
 * The Select tool [SEL-10, SEL-11, SEL-20]: a click selects the part under the pointer, repeated
 * clicks on one spot step through stacked parts, Shift or Ctrl toggles, a click on empty space
 * clears. Dragging draws a box: left to right selects what is inside (window), right to left what
 * it touches (crossing); Shift adds to the selection, Ctrl toggles.
 */

import { createMemo, createSignal, For, Show } from "solid-js";
import type { Vector3 } from "three";
import {
  type MovingSet,
  maxMove,
  maxRotate,
  maxStretch,
  movingSet,
  stretchLimiter,
} from "../collision/limits.ts";
import { pressureScale } from "../input/pie.ts";
import { formatForSettings } from "../model/format.ts";
import { faceWorld } from "../model/transforms.ts";
import type { Model } from "../model/types.ts";
import { snapshot } from "../render/projection.ts";
import { alignAlong, type Candidates, partCandidates, SNAP_PX } from "../snapping/snap.ts";
import { SnapGuides } from "../ui/overlay/SnapMarker.tsx";
import { boxMode, boxSelect, normalizeRect, type P2 } from "./boxSelect.ts";
import {
  type Aligner,
  type DragCommand,
  dragCommand,
  type Limiter,
  moveAlong,
  rotateBy,
  stretchTo,
} from "./handleDrag.ts";
import {
  AXIS_NAMES,
  type Glyph,
  glyphAt,
  type HandleSet,
  handleSet,
  layoutHandles,
} from "./handles.ts";
import { forView } from "./sectionSnap.ts";
import type { Tool, ToolContext, ToolPointer } from "./tool.ts";

const AXIS_COLORS = ["#e06c6c", "#7cc47c", "#6fa8dc"] as const;

interface HandleDrag {
  /** The model at the press: every preview starts from it. */
  model: Model;
  glyph: Glyph;
  set: HandleSet;
  vp: number;
  /**
   * The press, in viewport pixels and in the world. The drag is measured in the pixels of the
   * view as it was then, so the view can pan and zoom meanwhile [INPUT-23].
   */
  start: P2;
  startWorld: Vector3;
  last: P2;
  /** Where the drag has got to: the pointer's path, scaled down under light pressure [INPUT-20]. */
  at: P2;
  angle: number;
  unitsPerPx: number;
  view: { right: number[]; up: number[]; dir: number[] };
  previewed: boolean;
  candidates?: Candidates;
  moveSet?: MovingSet;
  stretchLimit?: (delta: number) => number;
}

interface BoxState {
  vp: number;
  /** Viewport-local pixels. */
  start: P2;
  end: P2;
}

export function selectTool(ctx: ToolContext): Tool {
  const { selection, prefs, store, ui } = ctx.session;
  const [box, setBox] = createSignal<BoxState | undefined>(undefined, { ownedWrite: true });
  /** A press on no handle: where a box would start, in the world, so it stays put [INPUT-23]. */
  let press: { vpId: number; world: Vector3 } | undefined;
  let drag: HandleDrag | undefined;
  const [dragging, setDragging] = createSignal(false, { ownedWrite: true });
  const [hovered, setHovered] = createSignal<string | undefined>(undefined, { ownedWrite: true });
  const [readout, setReadout] = createSignal<DragCommand | undefined>(undefined, {
    ownedWrite: true,
  });
  const handles = createMemo(() => handleSet(store.model(), selection.instances()));
  const settings = () => store.current().settings;
  const fmt = (c: DragCommand) =>
    c.angle
      ? `${Math.round(c.value * 10) / 10}°`
      : formatForSettings(c.value, settings(), { withUnit: true });

  /** The handles of one viewport and the pointer in its local pixels. */
  const glyphsFor = (p: ToolPointer) => {
    const set = handleSet(store.current(), selection.instances());
    if (!set) return undefined;
    const proj = snapshot(ctx.renderer, p.vp);
    const local = { x: p.x - p.vp.rect.x, y: p.y - p.vp.rect.y };
    return { set, proj, local, glyph: glyphAt(layoutHandles(proj, set), local) };
  };

  /** Flush alignment with the parts that aren't moving, within the snap radius [SEL-16]. */
  const aligner = (d: HandleDrag): Aligner => {
    if (!d.candidates) {
      const m = d.model;
      const iso = ui.isolated();
      const moving = new Set(d.set.insts);
      const others = Object.values(m.instances)
        .filter((i) => i.visible && !moving.has(i.id) && (!iso || iso.has(i.id)))
        .map((i) => i.id);
      d.candidates = partCandidates(m, others);
      // Not to what a section cuts away [VIEW-09].
      const vp = ctx.renderer.getViewports()[d.vp];
      if (vp) d.candidates = forView(ctx, vp, d.candidates);
    }
    const c = d.candidates;
    // The snap radius is in pixels of the view as zoomed now.
    const now = ctx.renderer.getViewports()[d.vp];
    const unitsPerPx = now ? ctx.renderer.frameOf(now).unitsPerPx : d.unitsPerPx;
    return (dir, moving, delta) => alignAlong(dir, moving, delta, c, SNAP_PX * unitsPerPx);
  };

  /** Collision prevention for this drag [COLL-02, COLL-05, COLL-06]; built once per drag. */
  const limiter = (d: HandleDrag): Limiter => {
    const m = d.model;
    return {
      move: (delta) => {
        d.moveSet ??= movingSet(m, d.set.insts);
        return maxMove(d.moveSet, delta);
      },
      rotate: (axis, pivot, angle) => {
        d.moveSet ??= movingSet(m, d.set.insts);
        return maxRotate(d.moveSet, axis, pivot, angle);
      },
      stretch: (g, delta) => {
        d.stretchLimit ??= stretchLimiter(m, g.spec.inst, g.spec.face);
        return d.stretchLimit(delta);
      },
    };
  };

  const endDrag = (keep: boolean) => {
    if (!drag) return;
    if (keep && drag.previewed) store.commit();
    else store.cancel();
    drag = undefined;
    setDragging(false);
    setReadout(undefined);
  };

  const apply = (c: DragCommand | undefined) => {
    if (!drag || !c) return;
    const r = store.preview(c.command, c.args);
    if (r.ok) {
      drag.previewed = true;
      setReadout(c);
    } else ui.notify(r.error, "error");
  };

  const finishBox = (shift: boolean, ctrl: boolean) => {
    const b = box();
    setBox(undefined);
    const vp = ctx.renderer.getViewports()[b?.vp ?? -1];
    if (!b || !vp) return;
    const m = store.current();
    const iso = ui.isolated();
    const shown = Object.values(m.instances)
      .filter((i) => i.visible && (!iso || iso.has(i.id)))
      .map((i) => i.id);
    const origin = { x: vp.rect.x, y: vp.rect.y };
    const toScreen = (p: Parameters<typeof ctx.renderer.toScreen>[1]) => {
      const s = ctx.renderer.toScreen(vp, p);
      return { x: s.x - origin.x, y: s.y - origin.y };
    };
    const ids = boxSelect(
      m,
      shown,
      toScreen,
      normalizeRect(b.start, b.end),
      boxMode(b.start, b.end),
    );
    const items = ids.map((id) => ({ kind: "inst" as const, id }));
    if (ctrl) for (const it of items) selection.toggle(it);
    else if (shift) selection.add(items);
    else selection.set(items);
  };

  return {
    id: "select",
    cursor: () => (hovered() || dragging() ? "pointer" : ""),
    prompt: () =>
      readout()
        ? `${(readout() as DragCommand).what} ${fmt(readout() as DragCommand)}${(readout() as DragCommand).blocked ? " (stopped by another part)" : ""} — type a value for an exact one; Shift: no snapping; Esc cancels`
        : box()
          ? boxMode((box() as BoxState).start, (box() as BoxState).end) === "window"
            ? "Window: selects parts entirely inside the box"
            : "Crossing: selects parts the box touches"
          : selection.items().length
            ? "Drag a handle to change the selection; Shift-click adds or removes"
            : "Click a part to select it; Shift-click adds; drag a box to select several",
    onHover(p) {
      setHovered(glyphsFor(p)?.glyph?.id);
    },
    onDown(p) {
      const g = glyphsFor(p);
      if (g?.glyph) {
        const model = store.current();
        store.beginPreview();
        drag = {
          model,
          glyph: g.glyph,
          set: g.set,
          vp: p.vp.id,
          start: g.local,
          startWorld: ctx.renderer.worldAt(p.vp, p.x, p.y),
          last: g.local,
          at: g.local,
          angle: 0,
          unitsPerPx: g.proj.unitsPerPx,
          view: { right: g.proj.right, up: g.proj.up, dir: g.proj.dir },
          previewed: false,
        };
        setDragging(true);
        return;
      }
      press = { vpId: p.vp.id, world: ctx.renderer.worldAt(p.vp, p.x, p.y) };
    },
    onDrag(p) {
      if (drag) {
        const vp = ctx.renderer.getViewports()[drag.vp];
        if (!vp) return;
        const path = ctx.renderer.worldAt(vp, p.x, p.y).sub(drag.startWorld);
        const { right, up } = ctx.renderer.basisOf(vp);
        const real = {
          x: drag.start.x + path.dot(right) / drag.unitsPerPx,
          y: drag.start.y - path.dot(up) / drag.unitsPerPx,
        };
        const k =
          p.pointerType === "pen" && prefs.current().pressureFine ? pressureScale(p.pressure) : 1;
        if (drag.glyph.kind === "rotate") {
          const c = drag.glyph.base;
          const a0 = Math.atan2(-(drag.last.y - c.y), drag.last.x - c.x);
          const a1 = Math.atan2(-(real.y - c.y), real.x - c.x);
          let d = a1 - a0;
          if (d > Math.PI) d -= 2 * Math.PI;
          if (d < -Math.PI) d += 2 * Math.PI;
          drag.angle += d * k;
        }
        drag.at = {
          x: drag.at.x + (real.x - drag.last.x) * k,
          y: drag.at.y + (real.y - drag.last.y) * k,
        };
        drag.last = real;
        const now = drag.at;
        apply(
          dragCommand({
            model: drag.model,
            glyph: drag.glyph,
            set: drag.set,
            start: drag.start,
            now,
            unitsPerPx: drag.unitsPerPx,
            view: drag.view,
            angle: drag.angle,
            step: settings().sliderStep,
            snap: !p.shift,
            align: aligner(drag),
            limit: settings().sketchMode ? undefined : limiter(drag),
          }),
        );
        return;
      }
      if (!press) return;
      const vp = ctx.renderer.getViewports()[press.vpId];
      if (!vp) return;
      const s = ctx.renderer.toScreen(vp, press.world);
      setBox({
        vp: press.vpId,
        start: { x: s.x - vp.rect.x, y: s.y - vp.rect.y },
        end: { x: p.x - vp.rect.x, y: p.y - vp.rect.y },
      });
    },
    onUp(p, click) {
      if (drag) return endDrag(!click);
      press = undefined;
      if (!click) return finishBox(p.shift, p.ctrl);
      const jitter =
        p.pointerType === "pen" ? prefs.current().jitter.pen : prefs.current().jitter.mouse;
      const hit = ctx.picker?.click(p.x, p.y, jitter);
      const toggle = p.shift || p.ctrl;
      if (!hit) {
        if (!toggle) selection.clear();
        return;
      }
      const item = { kind: "inst" as const, id: hit.instId };
      if (toggle) selection.toggle(item);
      else selection.set([item]);
    },
    onKey(e) {
      if (e.key === "Escape" && drag) {
        endDrag(false);
        return true;
      }
      if (e.key === "Escape" && box()) {
        press = undefined;
        setBox(undefined);
        return true;
      }
      return false;
    },
    entry: () => {
      if (!dragging() || !drag) return undefined;
      const g = drag.glyph;
      if (g.kind === "stretch") return { labels: [readout()?.what ?? "Size"] };
      if (g.kind === "move") return { labels: [`${AXIS_NAMES[g.axis]} distance`] };
      if (g.kind === "plane") return { labels: g.axes.map((a) => AXIS_NAMES[a]) };
      return { labels: ["Angle"] };
    },
    onEntry(values) {
      if (!drag) return;
      const g = drag.glyph;
      const [v0 = 0, v1 = 0] = values;
      let c: DragCommand | undefined;
      if (g.kind === "stretch") {
        const before = stretchTo(drag.model, g, 0, 0);
        c = before && { ...before, args: { ...(before.args as object), value: v0 }, value: v0 };
      } else if (g.kind === "move") c = moveAlong(drag.set, g.dir, v0, "Move");
      else if (g.kind === "plane") {
        const delta: [number, number, number] = [0, 0, 0];
        delta[g.axes[0]] = v0;
        delta[g.axes[1]] = v1;
        c = { ...moveAlong(drag.set, g.normal, 0, "Move"), args: { insts: drag.set.insts, delta } };
      } else c = rotateBy(drag.set, g.axis, (v0 * Math.PI) / 180);
      apply(c);
      endDrag(true);
    },
    onCancel() {
      endDrag(false);
      press = undefined;
      setBox(undefined);
    },
    overlay: (props) => (
      <>
        <Show when={!box() && ui.explode() === 0 && handles()}>
          {(set) => (
            <g class="handles">
              <For each={layoutHandles(props.proj, set())}>
                {(g) => (
                  <HandleGlyph
                    glyph={g}
                    hovered={hovered() === g.id}
                    active={dragging() && drag?.glyph.id === g.id && drag.vp === props.proj.id}
                  />
                )}
              </For>
            </g>
          )}
        </Show>
        <Show when={readout()?.guide}>
          {(g) => <SnapGuides proj={props.proj} guides={[g()]} />}
        </Show>
        <Show when={box()?.vp === props.proj.id ? box() : undefined}>
          {(b) => {
            const r = () => normalizeRect(b().start, b().end);
            return (
              <rect
                class={["select-box", boxMode(b().start, b().end)]}
                x={r().x0}
                y={r().y0}
                width={r().x1 - r().x0}
                height={r().y1 - r().y0}
              />
            );
          }}
        </Show>
      </>
    ),
  };
}

function HandleGlyph(props: { glyph: Glyph; hovered: boolean; active: boolean }) {
  const cls = () => ["handle", props.glyph.kind, { hovered: props.hovered, active: props.active }];
  const g = props.glyph;
  switch (g.kind) {
    case "stretch":
      return (
        <g class={cls()} data-handle={g.id}>
          <line x1={g.base.x} y1={g.base.y} x2={g.tip.x} y2={g.tip.y} />
          <circle cx={g.tip.x} cy={g.tip.y} r="5" />
        </g>
      );
    case "move":
      return (
        <g class={cls()} data-handle={g.id} style={{ color: AXIS_COLORS[g.axis] }}>
          <line x1={g.base.x} y1={g.base.y} x2={g.tip.x} y2={g.tip.y} />
          <polygon points={arrowHead(g.tip, g.unit)} />
        </g>
      );
    case "plane":
      return (
        <rect
          class={cls()}
          data-handle={g.id}
          x={g.at.x - 6}
          y={g.at.y - 6}
          width="12"
          height="12"
        />
      );
    case "rotate":
      return <circle class={cls()} data-handle={g.id} cx={g.base.x} cy={g.base.y} r={g.radius} />;
  }
}

function arrowHead(tip: P2, u: P2): string {
  const back = { x: tip.x - u.x * 10, y: tip.y - u.y * 10 };
  const n = { x: -u.y * 5, y: u.x * 5 };
  return `${tip.x},${tip.y} ${back.x + n.x},${back.y + n.y} ${back.x - n.x},${back.y - n.y}`;
}
