import { createSignal, For, onCleanup, onSettled } from "solid-js";
import { attachNavigation, type PointerInfo } from "../input/navigation.ts";
import { type Layout, type Viewport, ViewportHost } from "../render/viewportHost.ts";
import { geometryWorker } from "../worker/client.ts";

const COLORS = ["#c8a27a", "#b08560", "#d9b48f"];
const TAG_NAMES: Record<number, string> = {
  1: "leg blank face",
  2: "mortise A",
  3: "mortise B",
  4: "roundover",
  10: "apron A blank face",
  11: "tenon A",
  20: "apron B blank face",
  21: "tenon B",
};

/** Phase 0 task 0.6: scissored viewports, linked frame, navigation and pen hover picking. */
export function ViewportSpike() {
  const [pointer, setPointer] = createSignal<PointerInfo>();
  const [hover, setHover] = createSignal("—");
  const [selected, setSelected] = createSignal("—");
  const [stats, setStats] = createSignal("—");
  const [views, setViews] = createSignal<{ id: number; kind: string; rect: Viewport["rect"] }[]>(
    [],
  );
  const [active, setActive] = createSignal(0);
  let host: ViewportHost | undefined;
  let container: HTMLDivElement | undefined;
  let canvas: HTMLCanvasElement | undefined;

  onSettled(() => {
    if (!container || !canvas) return;
    const h = new ViewportHost(canvas, container);
    host = h;
    (window as unknown as { __viewportHost?: ViewportHost }).__viewportHost = h; // e2e hook
    const syncViews = (vps: readonly Viewport[]) =>
      setViews(vps.map((v) => ({ id: v.id, kind: v.kind, rect: { ...v.rect } })));
    h.onViewsChange(syncViews);
    syncViews(h.getViewports());
    h.onStats = (s) =>
      setStats(
        `${s.fps.toFixed(0)} fps · ${s.avgRenderMs.toFixed(2)} ms/frame · ${s.drawCalls} draws · ${s.triangles} tris`,
      );
    const detach = attachNavigation(h, {
      onPointer: setPointer,
      onHover: (hit) =>
        setHover(hit ? `${hit.partName} · ${TAG_NAMES[hit.tag] ?? `tag ${hit.tag}`}` : "—"),
      onSelect: (hit) => setSelected(hit ? hit.partName : "—"),
      onActiveViewport: (vp) => setActive(vp.id),
    });
    void geometryWorker()
      .legCorner()
      .then((r) => {
        h.setParts(
          r.parts.map((p, i) => ({
            id: `part-${i}`,
            name: p.name,
            positions: p.mesh.positions,
            indices: p.mesh.indices,
            tags: p.mesh.tags,
            color: COLORS[i % COLORS.length] ?? "#c8a27a",
          })),
        );
        container?.setAttribute("data-ready", "true");
      });
    onCleanup(() => {
      detach();
      h.dispose();
    });
  });

  const layout = (l: Layout) => host?.setLayout(l);

  return (
    <div class="viewport-spike">
      <div class="toolbar">
        <button type="button" onClick={() => layout("single")}>
          Single
        </button>
        <button type="button" onClick={() => layout("side")}>
          Side by side
        </button>
        <button type="button" onClick={() => layout("quad")}>
          Four views
        </button>
        <button type="button" onClick={() => host?.zoomToFit()}>
          Zoom to fit (Z)
        </button>
        <span class="hint">
          Middle: pan · Ctrl+middle: zoom · Alt+middle: orbit · wheel: zoom · keys F B L R T U I set
          the view
        </span>
      </div>
      <div class="viewport-area" ref={(el) => (container = el)}>
        <canvas ref={(el) => (canvas = el)} data-testid="viewport-canvas" />
        <For each={views()}>
          {(v) => (
            <div
              class={{ "viewport-label": true, active: v.id === active() }}
              style={{
                left: `${v.rect.x}px`,
                top: `${v.rect.y}px`,
                width: `${v.rect.width}px`,
                height: `${v.rect.height}px`,
              }}
            >
              <span>{v.kind}</span>
            </div>
          )}
        </For>
      </div>
      <div class="statusbar" data-testid="status">
        <span>
          Pointer: {pointer()?.type ?? "—"} · pressure {pointer()?.pressure.toFixed(2) ?? "—"} ·
          buttons {pointer()?.buttons ?? 0} · {pointer()?.gesture ?? "idle"}
        </span>
        <span data-testid="hover">Hover: {hover()}</span>
        <span data-testid="selected">Selected: {selected()}</span>
        <span data-testid="stats">{stats()}</span>
      </div>
    </div>
  );
}
