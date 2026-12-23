/**
 * The drawing area [UI-06, UI-12, VIEW-01, VIEW-02]: one canvas with single, side-by-side or quad
 * viewports. Each viewport has a view picker; the active one (last pressed or hovered) takes the
 * standard-view buttons and keys.
 */

import { createEffect, createSignal, For, onSettled, useContext } from "solid-js";
import { Box3, Vector3 } from "three";
import { SessionContext } from "../../app/session.ts";
import { attachNavigation } from "../../input/navigation.ts";
import { modelBox } from "../../model/transforms.ts";
import { Renderer, type Viewport } from "../../render/renderer.ts";
import { SceneSync } from "../../render/sceneSync.ts";
import type { ViewKind } from "../../render/views.ts";

const VIEW_LABELS: Record<ViewKind, string> = {
  front: "Front",
  back: "Back",
  left: "Left",
  right: "Right",
  top: "Top",
  bottom: "Bottom",
  iso: "Iso",
  free: "Orbit",
};
const PICKABLE: Exclude<ViewKind, "free">[] = [
  "front",
  "back",
  "left",
  "right",
  "top",
  "bottom",
  "iso",
];

/** The renderer, for features that draw into the viewports (scene sync, tools, overlays). */
export const [currentRenderer, setCurrentRenderer] = createSignal<Renderer | undefined>(undefined, {
  ownedWrite: true,
});

export function Viewports() {
  const session = useContext(SessionContext);
  const { store, prefs, ui, selection } = session;
  const [views, setViews] = createSignal<{ id: number; kind: ViewKind; rect: Viewport["rect"] }[]>(
    [],
  );
  const [active, setActive] = createSignal(0);
  let container: HTMLDivElement | undefined;
  let canvas: HTMLCanvasElement | undefined;
  let renderer: Renderer | undefined;
  const [scene, setScene] = createSignal<SceneSync | undefined>(undefined, { ownedWrite: true });

  /** Bounds of what is shown: visible (and isolated) parts, or a default box. */
  const visibleBox = (ids?: string[]) => {
    const m = store.current();
    const iso = ui.isolated();
    const shown = (ids ?? Object.keys(m.instances)).filter(
      (id) => m.instances[id]?.visible && (!iso || iso.has(id)),
    );
    const box = shown.length ? modelBox(m, shown) : new Box3();
    if (box.isEmpty()) {
      const inch = m.settings.units === "in";
      return new Box3(
        new Vector3(0, 0, 0),
        new Vector3(...((inch ? [24, 24, 24] : [600, 600, 600]) as [number, number, number])),
      );
    }
    return box;
  };

  const jitter = () => ({
    jitterPen: prefs.current().jitter.pen,
    jitterMouse: prefs.current().jitter.mouse,
  });

  onSettled(() => {
    if (!container || !canvas) return;
    const r = new Renderer(canvas, container, { layout: prefs.current().layout.viewports });
    renderer = r;
    r.bounds = () => visibleBox();
    const inch = store.current().settings.units === "in";
    r.setGrid(inch ? 96 : 2400, 96);
    const sync = (vps: readonly Viewport[]) =>
      setViews(vps.map((v) => ({ id: v.id, kind: v.kind, rect: { ...v.rect } })));
    const offViews = r.onViewsChange(sync);
    sync(r.getViewports());
    r.zoomToFit();
    const detach = attachNavigation(
      r,
      { onActiveViewport: (vp) => setActive(vp.id) },
      { viewKeys: false, ...jitter() },
    );
    const offRequests = ui.viewRequests.on((req) => {
      const vp = r.getViewports()[active()] ?? r.getViewports()[0];
      if (req.kind === "view" && vp) r.setView(vp, req.view);
      else if (req.kind === "fit") r.zoomToFit();
      else if (req.kind === "fitSelection") {
        const ids = selection.instances();
        r.fitBox(ids.length ? visibleBox(ids) : visibleBox());
      }
    });
    setCurrentRenderer(r);
    const sceneSync = session.geometry ? new SceneSync(r, session.geometry) : undefined;
    setScene(sceneSync);
    // Dashes of hidden lines stay about the same size on screen as the views zoom.
    const offCamera = r.onCameraChange(() => {
      const vp = r.getViewports()[0];
      if (vp) sceneSync?.setDashScale(r.frameOf(vp).unitsPerPx);
    });
    if (new URLSearchParams(location.search).has("e2e"))
      (window as unknown as { __mnwd: unknown }).__mnwd = {
        renderer: r,
        session,
        scene: sceneSync,
      };
    return () => {
      offRequests();
      offCamera();
      offViews();
      detach();
      setCurrentRenderer(undefined);
      setScene(undefined);
      sceneSync?.dispose();
      r.dispose();
    };
  });

  // Keep the scene in step with the model, the evaluated geometry and the display options.
  createEffect(
    () => ({
      scene: scene(),
      model: store.model(),
      evaluated: session.geometry?.instances(),
      isolated: ui.isolated(),
      highlightJoints: ui.jointHighlight(),
      xray: ui.xray(),
    }),
    (s) =>
      s.scene?.sync(s.model, {
        isolated: s.isolated,
        highlightJoints: s.highlightJoints,
        xray: s.xray,
      }),
  );

  // Layout changes from the toolbar, menu or preferences.
  createEffect(
    () => prefs.prefs().layout.viewports,
    (layout) => {
      if (renderer && renderer.getLayout() !== layout) {
        renderer.setLayout(layout);
        setActive(0);
      }
    },
  );

  return (
    <div class="viewports" ref={(el) => (container = el)}>
      <canvas ref={(el) => (canvas = el)} class="viewport-canvas" aria-label="Model views" />
      <For each={views()}>
        {(v) => (
          <div
            class={["viewport-frame", { active: v.id === active() && views().length > 1 }]}
            style={{
              left: `${v.rect.x}px`,
              top: `${v.rect.y}px`,
              width: `${v.rect.width}px`,
              height: `${v.rect.height}px`,
            }}
            data-view={v.kind}
          >
            <select
              class="viewport-view"
              aria-label={`View ${v.id + 1}`}
              title="Change this view"
              onChange={(e) => {
                const vp = renderer?.getViewports()[v.id];
                if (vp) renderer?.setView(vp, e.currentTarget.value as Exclude<ViewKind, "free">);
                setActive(v.id);
              }}
            >
              <For each={v.kind === "free" ? ["free" as const, ...PICKABLE] : PICKABLE}>
                {(k) => (
                  <option value={k} selected={k === v.kind} disabled={k === "free"}>
                    {VIEW_LABELS[k]}
                  </option>
                )}
              </For>
            </select>
          </div>
        )}
      </For>
    </div>
  );
}
