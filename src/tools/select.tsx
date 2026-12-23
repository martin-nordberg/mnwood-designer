/**
 * The Select tool [SEL-10, SEL-11, SEL-20]: a click selects the part under the pointer, repeated
 * clicks on one spot step through stacked parts, Shift or Ctrl toggles, a click on empty space
 * clears. Dragging draws a box: left to right selects what is inside (window), right to left what
 * it touches (crossing); Shift adds to the selection, Ctrl toggles.
 */

import { createSignal, Show } from "solid-js";
import { boxMode, boxSelect, normalizeRect, type P2 } from "./boxSelect.ts";
import type { Tool, ToolContext } from "./tool.ts";

interface BoxState {
  vp: number;
  /** Viewport-local pixels. */
  start: P2;
  end: P2;
}

export function selectTool(ctx: ToolContext): Tool {
  const { selection, prefs, store, ui } = ctx.session;
  const [box, setBox] = createSignal<BoxState | undefined>(undefined, { ownedWrite: true });
  let press: { x: number; y: number; vpId: number; origin: P2 } | undefined;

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
    prompt: () =>
      box()
        ? boxMode((box() as BoxState).start, (box() as BoxState).end) === "window"
          ? "Window: selects parts entirely inside the box"
          : "Crossing: selects parts the box touches"
        : selection.items().length
          ? "Drag a handle to change the selection; Shift-click adds or removes"
          : "Click a part to select it; Shift-click adds; drag a box to select several",
    onDown(p) {
      press = { x: p.x, y: p.y, vpId: p.vp.id, origin: { x: p.vp.rect.x, y: p.vp.rect.y } };
    },
    onDrag(p) {
      if (!press) return;
      const start = { x: press.x - press.origin.x, y: press.y - press.origin.y };
      setBox({ vp: press.vpId, start, end: { x: p.x - press.origin.x, y: p.y - press.origin.y } });
    },
    onUp(p, click) {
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
      if (e.key === "Escape" && box()) {
        press = undefined;
        setBox(undefined);
        return true;
      }
      return false;
    },
    onCancel() {
      press = undefined;
      setBox(undefined);
    },
    overlay: (props) => (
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
    ),
  };
}
