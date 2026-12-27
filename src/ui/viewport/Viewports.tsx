/**
 * The drawing area [UI-06, UI-12, VIEW-01, VIEW-02]: one canvas with single, side-by-side or quad
 * viewports. Each viewport's view cube picks its view (right click: views, perspective, viewing
 * distance, section plane, saved views); the active one (last pressed or hovered) takes the View
 * menu and keys. A viewport with a section plane shows a badge for it [VIEW-09]. Parts are kept
 * in step with the model by SceneSync; clicks select (cycling through stacked parts), hover
 * highlights [SEL-10, SEL-20, DUP-10].
 */

import { createEffect, createSignal, For, onSettled, Show, useContext } from "solid-js";
import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  Vector3,
} from "three";
import { VIEW_KEYS } from "../../app/actions.ts";
import { collisionWatcher } from "../../app/collisions.ts";
import { ActionsContext } from "../../app/context.ts";
import { restoreView } from "../../app/savedViews.ts";
import { selKey } from "../../app/selection.ts";
import { SessionContext } from "../../app/session.ts";
import type { ContextItem, SectionChange } from "../../app/ui.ts";
import { attachNavigation, type NavHost } from "../../input/navigation.ts";
import { PIE_ITEMS, pieSector, pressureScale } from "../../input/pie.ts";
import { explodeOffsets } from "../../model/explode.ts";
import { formatForSettings } from "../../model/format.ts";
import { modelBox, worldBox } from "../../model/transforms.ts";
import type { SectionPlane } from "../../model/types.ts";
import { Highlights } from "../../render/highlight.ts";
import { type PartHit, Picker } from "../../render/picking.ts";
import { type Projection, sameProjection, snapshot } from "../../render/projection.ts";
import { inPerspective, Renderer, type Viewport } from "../../render/renderer.ts";
import { SceneSync } from "../../render/sceneSync.ts";
import {
  AXIS_NAMES,
  axisSection,
  flipSection,
  followRef,
  sectionLabel,
} from "../../render/section.ts";
import { SectionCaps } from "../../render/sectionCaps.ts";
import { SectionVisual } from "../../render/sectionVisual.ts";
import { isStandard, VIEW_DISTANCES, type ViewKind } from "../../render/views.ts";
import { choosePlane, rayOnPlane } from "../../tools/createMath.ts";
import { ToolHost } from "../../tools/host.ts";
import { toolFactories } from "../../tools/index.ts";
import { newSection, planeAtHit } from "../../tools/section.tsx";
import { selectTool } from "../../tools/select.tsx";
import type { ToolContext, ToolPointer } from "../../tools/tool.ts";
import { dimensionsPadPx } from "../overlay/Dimensions.tsx";
import { registerOverlay, ViewportOverlay } from "../overlay/overlays.tsx";
import { PART_ITEMS } from "./ContextMenu.tsx";
import { InlineEntry } from "./InlineEntry.tsx";
import { ViewCube } from "./ViewCube.tsx";

const VIEW_LABELS: Record<Exclude<ViewKind, "free">, string> = {
  front: "Front",
  back: "Back",
  left: "Left",
  right: "Right",
  top: "Top",
  bottom: "Bottom",
  iso: "Iso",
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

/** What tools and overlays need from the drawing area. */
export interface ViewportServices {
  renderer: Renderer;
  scene?: SceneSync;
  picker?: Picker;
  highlights?: Highlights;
  /** The translucent section plane, on request [VIEW-09]. */
  sectionVisual?: SectionVisual;
  /** The section planes' cut faces [VIEW-09]. */
  caps?: SectionCaps;
}

/** The live services, for tools and overlays (one drawing area per window). */
export const [viewportServices, setViewportServices] = createSignal<ViewportServices | undefined>(
  undefined,
  {
    ownedWrite: true,
  },
);

export function Viewports() {
  const session = useContext(SessionContext);
  const { store, prefs, ui, selection } = session;
  const actions = useContext(ActionsContext);
  const [views, setViews] = createSignal<
    {
      id: number;
      kind: ViewKind;
      rect: Viewport["rect"];
      perspective: boolean;
      distance: number;
      section?: SectionPlane;
    }[]
  >([]);
  const [active, setActive] = createSignal(0);
  /** One projection per viewport, refreshed once per frame while cameras move (§10.6). */
  const [toolHost, setToolHost] = createSignal<ToolHost | undefined>(undefined, {
    ownedWrite: true,
  });
  const [projections, setProjections] = createSignal<Projection[]>([], { ownedWrite: true });
  let container: HTMLDivElement | undefined;
  let canvas: HTMLCanvasElement | undefined;

  /** Bounds of what is shown: visible (and isolated) parts, or a default box. */
  const visibleBox = (ids?: string[]) => {
    const m = store.current();
    const iso = ui.isolated();
    const shown = (ids ?? Object.keys(m.instances)).filter(
      (id) => m.instances[id]?.visible && (!iso || iso.has(id)),
    );
    const k = ui.explode();
    const offsets = k > 0 ? explodeOffsets(m, k) : undefined;
    const box = new Box3();
    // Exploded parts count where they're drawn [VIEW-06].
    for (const id of shown) {
      const b = modelBox(m, [id]);
      const o = offsets?.get(id);
      if (o) b.translate(new Vector3(...o));
      box.union(b);
    }
    if (!box.isEmpty()) return box;
    const s = m.settings.units === "in" ? 24 : 600;
    return new Box3(new Vector3(0, 0, 0), new Vector3(s, s, s));
  };
  const jitterFor = (pointerType: string) =>
    pointerType === "pen" ? prefs.current().jitter.pen : prefs.current().jitter.mouse;

  onSettled(() => {
    if (!container || !canvas) return;
    const r = new Renderer(canvas, container, { layout: prefs.current().layout.viewports });
    // The model's box, for the camera's near and far planes every frame: computed once per
    // model state, isolation and explode, not per frame (500 parts) [NFR-01].
    let boundsFor: unknown[] = [];
    let boundsBox = new Box3();
    r.bounds = () => {
      const key = [store.current(), ui.isolated(), ui.explode()];
      if (key.some((k, i) => k !== boundsFor[i])) {
        boundsFor = key;
        boundsBox = visibleBox();
      }
      return boundsBox.clone();
    };
    r.setGrid(store.current().settings.units === "in" ? 96 : 2400, 96);
    const syncViews = (vps: readonly Viewport[]) =>
      setViews(
        vps.map((v) => ({
          id: v.id,
          kind: v.kind,
          rect: { ...v.rect },
          perspective: inPerspective(v),
          distance: v.distance,
          ...(v.section ? { section: v.section } : {}),
        })),
      );
    const offViews = r.onViewsChange(syncViews);
    let projectionsStale = true;
    const offStale = r.onCameraChange(() => {
      projectionsStale = true;
    });
    const offFrame = r.onBeforeRender(() => {
      if (!projectionsStale) return;
      projectionsStale = false;
      // A viewport whose camera didn't move keeps its projection object, so its overlays (its
      // dimensions above all) aren't laid out again while another view orbits [NFR-01].
      const before = projections();
      setProjections(
        r.getViewports().map((vp) => {
          const next = snapshot(r, vp);
          const old = before[vp.id];
          return old && sameProjection(old, next) ? old : next;
        }),
      );
    });
    syncViews(r.getViewports());
    // Fits leave room round the model for its dimensions, below and to the right.
    r.fitPad = (vp) =>
      ui.dimensionsVisible() && ui.explode() === 0 && isStandard(vp.kind)
        ? dimensionsPadPx(store.current(), vp.kind, ui.isolated())
        : 0;
    r.zoomToFit();

    const scene = session.geometry ? new SceneSync(r, session.geometry) : undefined;
    const picker = scene
      ? new Picker(r, scene, session.geometry, () => store.current())
      : undefined;
    const highlights = scene
      ? new Highlights(scene, session.geometry, () => store.current())
      : undefined;
    if (highlights) r.overlay.add(highlights.group);
    const sectionVisual = new SectionVisual(r);
    const caps =
      scene && session.geometry
        ? new SectionCaps(r, scene, session.geometry, () => ({
            model: store.current(),
            explode: ui.explode(),
            xray: ui.xray(),
          }))
        : undefined;
    if (picker && caps) picker.caps = (id) => caps.meshes(id);
    // Hidden-line dashes stay about the same size on screen as the views zoom.
    const offCamera = r.onCameraChange(() => {
      const vp = r.getViewports()[0];
      if (vp) scene?.setDashScale(r.frameOf(vp).unitsPerPx);
    });

    const toolContext: ToolContext = {
      session,
      renderer: r,
      scene,
      picker,
      highlights,
      caps,
      sectionVisual,
    };
    const tools = new ToolHost({
      units: () => store.current().settings.units,
      factories: toolFactories(toolContext),
      fallback: () => selectTool(toolContext),
    });
    tools.setTool(ui.tool());
    setToolHost(tools);
    /** A tool event for a canvas point; the part under it is picked on first use. */
    const pointer = (
      x: number,
      y: number,
      e: PointerEvent,
      known?: PartHit,
    ): ToolPointer | undefined => {
      const vp = r.viewportAt(x, y);
      if (!vp) return undefined;
      let hit: PartHit | undefined = known;
      let picked = known !== undefined;
      return {
        x,
        y,
        vp,
        hit: () => {
          if (!picked) {
            hit = picker?.pick(x, y);
            picked = true;
          }
          return hit;
        },
        shift: e.shiftKey,
        ctrl: e.ctrlKey || e.metaKey,
        alt: e.altKey,
        pressure: e.pressure,
        pointerType: e.pointerType,
      };
    };
    // The tool sees keys first (Escape cancels its operation before leaving it).
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector("dialog[open]")) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable]")) return;
      if (tools.key(e)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("keydown", onKey, true);

    /** Orbit around the selection, or the visible model [INPUT-04]. */
    const pivot = () => {
      const ids = selection.instances();
      return visibleBox(ids.length ? ids : undefined).getCenter(new Vector3());
    };
    const host: NavHost<PartHit> = {
      canvas: r.canvas,
      viewportAt: (x, y) => r.viewportAt(x, y),
      pan: (vp, dx, dy) => r.pan(vp, dx, dy),
      zoom: (vp, f, a) => r.zoom(vp, f, a),
      orbit: (vp, yaw, pitch) => r.orbit(vp, yaw, pitch, pivot()),
      changeDistance: (vp, factor) => {
        if (!inPerspective(vp)) return false;
        r.setDistance(vp, vp.distance * factor);
        return true;
      },
      setView: (vp, kind) => r.setView(vp, kind),
      zoomToFit: () => r.zoomToFit(),
      renderContinuously: (ms) => r.renderContinuously(ms),
      pick: (x, y) => picker?.pick(x, y),
    };
    const detach = attachNavigation(
      host,
      {
        onActiveViewport: (vp) => setActive(vp.id),
        onPointer: (p) => {
          // The point on the UCS plane facing the view (as the Create tool uses), so the depth
          // coordinate means something [UI-05, PROP-02].
          const vp = r.viewportAt(p.x, p.y);
          if (!vp) return ui.setCursor(undefined);
          const dir = r.basisOf(vp).dir;
          const plane = choosePlane(dir, isStandard(vp.kind), store.current().ucsOrigin);
          const at = rayOnPlane(plane, r.worldAt(vp, p.x, p.y), r.rayDir(vp, p.x, p.y));
          ui.setCursor(at ? (at.toArray() as [number, number, number]) : undefined);
        },
        onHover: (hit, x, y, e) => {
          ui.setHover(hit ? { kind: "inst", id: hit.instId } : undefined);
          const p = x !== undefined && y !== undefined && e ? pointer(x, y, e, hit) : undefined;
          if (p && e) tools.hover(p, { x: e.clientX, y: e.clientY });
        },
        onContextMenu: (hit, x, y) => {
          // A part not yet selected becomes the selection, as in most editors.
          if (hit && !selection.has({ kind: "inst", id: hit.instId }))
            selection.set([{ kind: "inst", id: hit.instId }]);
          const box = r.canvas.getBoundingClientRect();
          const vp = r.viewportAt(x, y);
          ui.openContextMenu({
            x: box.left + x,
            y: box.top + y,
            target: hit ? { kind: "inst", id: hit.instId } : undefined,
            // A face: a section plane on it, and the Section tool to adjust it [VIEW-09].
            ...(hit && vp
              ? {
                  items: [
                    ...PART_ITEMS,
                    "-",
                    { label: "Section here", run: () => sectionHere(vp, hit) },
                  ],
                }
              : {}),
          });
        },
        onPieOpen: (x, y) => {
          ui.closeContextMenu();
          const box = r.canvas.getBoundingClientRect();
          ui.setPie({ x: box.left + x, y: box.top + y, sector: undefined });
        },
        onPieMove: (x, y) => {
          const pie = ui.pie();
          if (!pie) return;
          const box = r.canvas.getBoundingClientRect();
          const sector = pieSector(box.left + x - pie.x, box.top + y - pie.y);
          if (sector !== pie.sector) ui.setPie({ ...pie, sector });
        },
        onPieClose: () => {
          const item = PIE_ITEMS[ui.pie()?.sector ?? -1];
          ui.setPie(undefined);
          if (item) actions.get(item.action).run();
        },
        onLeftDown: (x, y, e) => {
          const p = pointer(x, y, e);
          if (p) tools.down(p, { x: e.clientX, y: e.clientY });
        },
        onLeftDrag: (x, y, e) => {
          const p = pointer(x, y, e);
          if (p) tools.drag(p, { x: e.clientX, y: e.clientY });
        },
        onLeftUp: (x, y, e, click) => {
          const p = pointer(x, y, e);
          if (p) tools.up(p, click);
        },
        onLeftCancel: () => tools.cancel(),
      },
      // Jitter follows the preferences live [INPUT-13].
      // Pressure makes the zoom and distance drags finer, when it's on [INPUT-20]; a pen hovering
      // with a side switch down reports none.
      {
        viewKeys: false,
        jitterPen: 4,
        jitterMouse: 2,
        jitter: jitterFor,
        dragScale: (e) =>
          e.pointerType === "pen" && e.pressure > 0 && prefs.current().pressureFine
            ? pressureScale(e.pressure)
            : 1,
      },
    );
    const offRequests = ui.viewRequests.on((req) => {
      const vp = r.getViewports()[active()] ?? r.getViewports()[0];
      if (req.kind === "view" && vp) r.setView(vp, req.view);
      else if (req.kind === "fit") r.zoomToFit();
      else if (req.kind === "capture")
        req.done(vp ? r.capture(vp) : Promise.reject(new Error("There is no view to save.")));
      else if (req.kind === "camera") req.done(vp ? r.cameraOf(vp) : undefined);
      else if (req.kind === "restoreCamera") {
        const target = req.viewport === undefined ? vp : r.getViewports()[req.viewport];
        if (target) r.restoreCamera(target, req.camera);
      } else if (req.kind === "perspective") {
        if (vp) r.setPerspective(vp, req.on);
      } else if (req.kind === "distance") {
        if (vp && inPerspective(vp)) {
          if (req.value !== undefined) r.setDistance(vp, req.value);
          else if (req.step) r.stepDistance(vp, req.step);
        }
      } else if (req.kind === "fitSelection") {
        const ids = req.ids ?? selection.instances();
        r.fitBox(visibleBox(ids.length ? ids : undefined));
      } else if (req.kind === "section") {
        const target = req.viewport === undefined ? vp : r.getViewports()[req.viewport];
        if (target) changeSection(target, req.change);
      }
    });
    /** Put a section plane on the face under a right click, and adjust it with the tool. */
    const sectionHere = (vp: Viewport, hit: PartHit) => {
      const k = ui.explode();
      const m = store.current();
      const plane = planeAtHit(m, hit, k > 0 ? explodeOffsets(m, k) : undefined);
      if (!plane) return;
      r.setSection(vp, newSection(plane, vp.section));
      setActive(vp.id);
      ui.setTool("section");
    };
    /** A section request [VIEW-09]: options carry over when a new plane replaces the old. */
    const changeSection = (vp: Viewport, change: SectionChange) => {
      const s = vp.section;
      if (change.op === "axis") {
        const ids = selection.instances();
        const center = visibleBox(ids.length ? ids : undefined).getCenter(new Vector3());
        const next = axisSection(
          change.axis,
          center.toArray() as [number, number, number],
          r.basisOf(vp).dir.toArray() as [number, number, number],
        );
        r.setSection(vp, {
          ...next,
          ghost: s?.ghost ?? false,
          ...(s?.scope ? { scope: s.scope } : {}),
        });
      } else if (change.op === "set") r.setSection(vp, change.section);
      else if (change.op === "remove") r.setSection(vp, undefined);
      else if (!s) return;
      else if (change.op === "toggle") r.setSection(vp, { ...s, on: !s.on });
      else if (change.op === "flip") r.setSection(vp, flipSection(s));
      else if (change.op === "ghost") r.setSection(vp, { ...s, ghost: !s.ghost });
      else if (change.op === "scope") {
        const { scope, ...whole } = s;
        const ids = selection.instances();
        if (scope) r.setSection(vp, whole);
        else if (ids.length) r.setSection(vp, { ...s, scope: ids });
      }
      if (!vp.section) sectionVisual.show(vp.id, undefined);
    };

    setViewportServices({ renderer: r, scene, picker, highlights, sectionVisual, caps });
    if (new URLSearchParams(location.search).has("e2e"))
      (window as unknown as { __mnwd: unknown }).__mnwd = {
        renderer: r,
        session,
        scene,
        picker,
        caps,
        sectionVisual,
        tools,
        /** A part's world box, rounded to 1/10000. */
        boxOf: (id: string) => {
          const b = worldBox(store.current(), id);
          const round = (v: Vector3) => v.toArray().map((x) => Math.round(x * 1e4) / 1e4 + 0);
          return { min: round(b.min), max: round(b.max) };
        },
      };
    return () => {
      offRequests();
      window.removeEventListener("keydown", onKey, true);
      tools.dispose();
      setToolHost(undefined);
      offCamera();
      offViews();
      offStale();
      offFrame();
      detach();
      ui.setCursor(undefined);
      setViewportServices(undefined);
      highlights?.dispose();
      sectionVisual.dispose();
      caps?.dispose();
      scene?.dispose();
      r.dispose();
    };
  });

  // Keep the scene in step with the model, the evaluated geometry and the display options.
  createEffect(
    () => ({
      scene: viewportServices()?.scene,
      model: store.model(),
      evaluated: session.geometry?.instances(),
      isolated: ui.isolated(),
      highlightJoints: ui.jointHighlight(),
      xray: ui.xray(),
      hiddenLine: ui.hiddenLine(),
      textures: session.prefs.prefs().appearance === "texture",
      explode: ui.explode(),
    }),
    (s) =>
      s.scene?.sync(s.model, {
        isolated: s.isolated,
        highlightJoints: s.highlightJoints,
        xray: s.xray,
        hiddenLine: s.hiddenLine,
        textures: s.textures,
        explode: s.explode > 0 ? explodeOffsets(s.model, s.explode) : undefined,
      }),
  );

  // Planes on a face follow it as the part moves or resizes, or as the view explodes [VIEW-09].
  createEffect(
    () => ({ r: viewportServices()?.renderer, model: store.model(), explode: ui.explode() }),
    ({ r, model, explode }) => {
      if (!r) return;
      const offsets = explode > 0 ? explodeOffsets(model, explode) : undefined;
      for (const vp of r.getViewports()) {
        const s = vp.section;
        if (!s?.ref) continue;
        const next = followRef(model, s, offsets);
        if (next !== s) r.setSection(vp, next);
      }
    },
  );

  // Cut faces follow the sections, the model, its evaluated parts and the explode [VIEW-09].
  createEffect(
    () => ({
      caps: viewportServices()?.caps,
      sections: views().map((v) => v.section),
      model: store.model(),
      evaluated: session.geometry?.instances(),
      explode: ui.explode(),
    }),
    ({ caps }) => caps?.refresh(),
  );

  // Selection and hover display: tinted parts, outlined linked siblings, face overlays.
  createEffect(
    () => {
      const m = store.model();
      const items = selection.items();
      const selected = new Set(selection.instances());
      const groups = new Set([...selected].flatMap((id) => m.instances[id]?.link?.groupId ?? []));
      const siblings = new Set(
        Object.values(m.instances)
          .filter((i) => i.link && groups.has(i.link.groupId) && !selected.has(i.id))
          .map((i) => i.id),
      );
      const hover = ui.hover();
      const hoverFace =
        hover?.kind === "face" && !items.some((s) => selKey(s) === selKey(hover))
          ? [{ instId: hover.inst, face: hover.face, hover: true }]
          : [];
      return {
        services: viewportServices(),
        evaluated: session.geometry?.instances(),
        state: { selected, siblings, hovered: hover?.kind === "inst" ? hover.id : undefined },
        faces: [
          ...items.flatMap((s) => (s.kind === "face" ? [{ instId: s.inst, face: s.face }] : [])),
          ...hoverFace,
        ],
      };
    },
    (h) => {
      h.services?.scene?.setHighlight(h.state);
      h.services?.highlights?.set(h.faces, []);
      h.services?.renderer.requestRender();
    },
  );

  // The active tool: switch on request, show its prompt, cursor and overlay [UI-05].
  createEffect(
    () => ({ host: toolHost(), id: ui.tool() }),
    ({ host, id }) => host?.setTool(id),
  );
  createEffect(
    () => {
      const tool = toolHost()?.tool();
      return { tool, prompt: tool?.prompt() ?? "", cursor: tool?.cursor?.() ?? "" };
    },
    ({ tool, prompt, cursor }) => {
      ui.setPrompt(prompt);
      if (canvas) canvas.style.cursor = cursor;
      if (!tool?.overlay) return;
      return registerOverlay("tool", tool.overlay, 10);
    },
  );

  // Overlapping parts: their intersections in red, seen through everything [COLL-01, UI-04].
  createEffect(
    () => ({ r: viewportServices()?.renderer, overlaps: collisionWatcher()?.overlaps() ?? [] }),
    ({ r, overlaps }) => {
      if (!r || !overlaps.length) return;
      const group = new Group();
      group.name = "overlaps";
      const fill = new MeshBasicMaterial({
        color: 0xff3b30,
        transparent: true,
        opacity: 0.55,
        depthTest: false,
        side: DoubleSide,
      });
      for (const o of overlaps) {
        const g = new BufferGeometry();
        g.setAttribute("position", new BufferAttribute(new Float32Array(o.mesh.positions), 3));
        g.setIndex(new BufferAttribute(new Uint32Array(o.mesh.indices), 1));
        const mesh = new Mesh(g, fill);
        mesh.renderOrder = 5;
        mesh.userData.overlap = [o.a, o.b];
        group.add(mesh);
      }
      r.overlay.add(group);
      r.requestRender();
      return () => {
        r.overlay.remove(group);
        for (const c of group.children) (c as Mesh).geometry.dispose();
        fill.dispose();
        r.requestRender();
      };
    },
  );

  // Layout changes from the toolbar, menu or preferences.
  createEffect(
    () => ({ layout: prefs.prefs().layout.viewports, r: viewportServices()?.renderer }),
    ({ layout, r }) => {
      if (r && r.getLayout() !== layout) {
        r.setLayout(layout);
        setActive(0);
      }
    },
  );

  // The active view, for the View menu's perspective items.
  createEffect(
    () => views()[active()],
    (v) =>
      ui.setActiveView(
        v
          ? {
              index: v.id,
              kind: v.kind,
              perspective: v.perspective,
              distance: v.distance,
              ...(v.section ? { section: v.section } : {}),
            }
          : undefined,
      ),
  );

  /** Switch viewport `id` to a standard view or iso, and make it the active one. */
  const pickView = (id: number, kind: Exclude<ViewKind, "free">) => {
    const vp = viewportServices()?.renderer.getViewports()[id];
    if (vp) viewportServices()?.renderer.setView(vp, kind);
    setActive(id);
  };

  /** The view cube's menu: every view and saved view, for its own viewport [VIEW-02, VIEW-08]. */
  const viewMenu = (id: number): ContextItem[] => {
    const saved = Object.values(store.model().savedViews);
    const r = viewportServices()?.renderer;
    const vp = r?.getViewports()[id];
    const persp = !!vp && inPerspective(vp);
    return [
      ...PICKABLE.map((k) => ({
        label: VIEW_LABELS[k],
        shortcut: VIEW_KEYS[k],
        run: () => pickView(id, k),
      })),
      "-",
      {
        label: "Perspective",
        shortcut: "P",
        checked: persp,
        run: () => vp && r?.setPerspective(vp, !persp),
      },
      // Where the eye stands [VIEW-01, INPUT-17]; [ and ] step between.
      ...(persp && vp
        ? [
            { heading: "Viewing distance" },
            ...VIEW_DISTANCES.map((d) => ({
              label: d.label,
              checked: Math.abs(vp.distance - d.value) < 1e-6,
              radio: true,
              run: () => r?.setDistance(vp, d.value),
            })),
          ]
        : []),
      ...sectionMenu(id, vp?.section),
      ...(saved.length
        ? [
            { heading: "Saved views" },
            // Its camera and section here, and its parts, explode and X-ray.
            ...saved.map((s) => ({ label: s.name, run: () => restoreView(session, s.id, id) })),
          ]
        : []),
    ];
  };

  /** The view cube menu's section commands [VIEW-09]. */
  const sectionMenu = (id: number, s: SectionPlane | undefined): ContextItem[] => {
    const change = (c: SectionChange) => () => {
      setActive(id);
      ui.viewRequests.emit({ kind: "section", change: c, viewport: id });
    };
    return [
      { heading: "Section" },
      ...([0, 1, 2] as const).map((axis) => ({
        label: `Cut along ${AXIS_NAMES[axis]}`,
        run: change({ op: "axis", axis }),
      })),
      ...(s
        ? [
            { label: "On", shortcut: "Shift+S", checked: s.on, run: change({ op: "toggle" }) },
            { label: "Flip", run: change({ op: "flip" }) },
            { label: "Show removed side", checked: s.ghost, run: change({ op: "ghost" }) },
            {
              label: "Selected parts only",
              checked: s.scope !== undefined,
              disabled: !s.scope && selection.instances().length === 0,
              run: change({ op: "scope" }),
            },
            { label: "Remove", run: change({ op: "remove" }) },
          ]
        : []),
    ];
  };

  /** Show the section plane while the badge is hovered. */
  const showPlane = (id: number, on: boolean) => {
    const services = viewportServices();
    const vp = services?.renderer.getViewports()[id];
    const s = vp?.section;
    services?.sectionVisual?.show(
      id,
      on && s
        ? { normal: s.normal, point: s.point, bounds: services.renderer.bounds() }
        : undefined,
    );
  };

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
            <Show when={projections()[v.id]}>{(proj) => <ViewportOverlay proj={proj()} />}</Show>
            {/* Always shown: it is each viewport's view picker (right click for its menu). */}
            <Show when={projections()[v.id]}>
              {(proj) => (
                <ViewCube
                  proj={proj()}
                  jitter={jitterFor}
                  onPick={(kind) => pickView(v.id, kind)}
                  onMenu={(x, y) => {
                    setActive(v.id);
                    ui.openContextMenu({ x, y, items: viewMenu(v.id) });
                  }}
                />
              )}
            </Show>
            <Show when={v.section}>
              {(s) => (
                <div
                  class={["section-badge", { off: !s().on }]}
                  data-section={s().on ? "on" : "off"}
                  onPointerEnter={() => showPlane(v.id, true)}
                  onPointerLeave={() => showPlane(v.id, false)}
                >
                  {/* Tapping the label reopens the Section tool on this plane. */}
                  <button
                    type="button"
                    class="section-badge-label"
                    title="Adjust the section"
                    onClick={() => {
                      showPlane(v.id, false);
                      setActive(v.id);
                      ui.setTool("section");
                    }}
                  >
                    Section ·{" "}
                    {sectionLabel(store.model(), s(), (x) =>
                      formatForSettings(x, store.model().settings),
                    )}
                  </button>
                  <button
                    type="button"
                    class="section-badge-remove"
                    title="Remove the section"
                    aria-label="Remove the section"
                    onClick={() => {
                      showPlane(v.id, false);
                      ui.viewRequests.emit({
                        kind: "section",
                        change: { op: "remove" },
                        viewport: v.id,
                      });
                    }}
                  >
                    ×
                  </button>
                </div>
              )}
            </Show>
          </div>
        )}
      </For>
      <Show when={toolHost()?.entry()}>
        {(entry) => (
          <InlineEntry
            state={entry()}
            onSubmit={(text) => toolHost()?.submitEntry(text)}
            onCancel={() => toolHost()?.closeEntry()}
          />
        )}
      </Show>
    </div>
  );
}
