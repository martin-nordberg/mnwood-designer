/**
 * The viewport renderer [UI-06, UI-12, VIEW-01, VIEW-02, VIEW-04] (design §10.1): one WebGL
 * canvas drawing several scissored viewports, rendered on demand. Standard views are always
 * orthographic and share one drafting frame, so panning or zooming one keeps the others aligned
 * on their shared axes; iso and orbited ("free") views keep their own frame, follow zoom-to-fit
 * only, and can be drawn in perspective from a chosen viewing distance (views.ts).
 *
 * Scene content is added by others: `world` holds the parts (scene sync, 1C.2) and `overlay`
 * holds handles and previews.
 */

import {
  AmbientLight,
  Box3,
  Color,
  DirectionalLight,
  GridHelper,
  Group,
  type Intersection,
  type Object3D,
  OrthographicCamera,
  PerspectiveCamera,
  type Quaternion,
  Raycaster,
  Scene,
  Sphere,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import type { Quat, SavedView, SectionPlane, Vec3 } from "../model/types.ts";
import { LAYOUT_VIEWS, type Layout, layoutRects, type Rect } from "./layout.ts";
import {
  type Basis,
  basisToQuaternion,
  clampDistance,
  DEFAULT_DISTANCE,
  DISTANCE_STEP,
  eyeDistance,
  type Frame,
  fieldOfView,
  fitFrame,
  isStandard,
  orbit,
  pan,
  perspectiveFitScale,
  quaternionToBasis,
  type ViewKind,
  viewBasis,
  worldAt,
  zoomAt,
} from "./views.ts";

export type { Layout, Rect };

export interface Viewport {
  id: number;
  kind: ViewKind;
  rect: Rect;
  /** Own frame, used by iso and free views. */
  own: Frame;
  q: Quaternion;
  /** Drawn in perspective; standard views ignore it and stay orthographic [VIEW-01]. */
  perspective: boolean;
  /** Perspective viewing distance, in model diameters (views.ts). */
  distance: number;
  /** The camera in use: `ortho`, or `persp` in a perspective view. */
  camera: OrthographicCamera | PerspectiveCamera;
  ortho: OrthographicCamera;
  persp: PerspectiveCamera;
  /** Its section plane, if it has one [VIEW-09]. */
  section?: SectionPlane;
}

/** Whether a viewport is drawn in perspective: only iso and free views can be. */
export function inPerspective(vp: Pick<Viewport, "kind" | "perspective">): boolean {
  return vp.perspective && !isStandard(vp.kind);
}

export interface FrameStats {
  fps: number;
  avgRenderMs: number;
  drawCalls: number;
  triangles: number;
}

export const BACKGROUND = new Color("#16233a");
const EMPTY_BOUNDS = new Box3(new Vector3(0, 0, 0), new Vector3(24, 24, 24));
const VIEW_ANIMATION_MS = 200;
export const MIN_UNITS_PER_PX = 1e-4;
export const MAX_UNITS_PER_PX = 50;

export class Renderer {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  /** Parts. */
  readonly world = new Group();
  /** Handles, previews and guides. */
  readonly overlay = new Group();
  protected readonly raycaster = new Raycaster();
  protected viewports: Viewport[] = [];
  protected shared: Frame = { center: new Vector3(), unitsPerPx: 0.05 };
  protected layout: Layout = "quad";
  protected width = 1;
  protected height = 1;
  private grid: GridHelper;
  private pending = false;
  /** The viewports the next frame draws; all of them when the scene or the layout changed. */
  private dirty = new Set<Viewport>();
  private allDirty = true;
  private readonly resizeObserver: ResizeObserver;
  private frames = 0;
  private renderMs = 0;
  private statsStart = performance.now();
  private continuousUntil = 0;
  private readonly viewListeners = new Set<(vps: readonly Viewport[]) => void>();
  private readonly cameraListeners = new Set<() => void>();
  private readonly beforeRender = new Set<() => void>();
  private readonly viewportListeners = new Set<(vp: Viewport) => void>();
  /** Model bounds for zoom to fit and the iso pivot. */
  bounds: () => Box3 = () => EMPTY_BOUNDS.clone();
  onStats?: (s: FrameStats) => void;

  constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly container: HTMLElement,
    options: { layout?: Layout; kinds?: ViewKind[] } = {},
  ) {
    // The canvas keeps its pixels between frames, so a frame draws only the viewports that
    // changed: orbiting the 3-D view leaves the other three as they are [NFR-01].
    this.renderer = new WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2)); // [NFR-11]
    this.renderer.setScissorTest(true);
    this.renderer.info.autoReset = false;
    // Section planes clip per material, set for each viewport's pass [VIEW-09].
    this.renderer.localClippingEnabled = true;

    this.scene.add(new AmbientLight(0xffffff, 1.1));
    const key = new DirectionalLight(0xffffff, 1.6);
    key.position.set(1, -2, 3);
    const fill = new DirectionalLight(0xffffff, 0.6);
    fill.position.set(-2, 1, 1);
    this.grid = this.makeGrid(96, 96);
    this.scene.add(key, fill, this.grid, this.world, this.overlay);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.setLayout(options.layout ?? "quad", options.kinds);
    this.resize();
  }

  dispose(): void {
    this.resizeObserver.disconnect();
    this.grid.geometry.dispose();
    this.renderer.dispose();
  }

  /** The floor grid [VIEW-04]: `size` across, one line per `divisions`. */
  setGrid(size: number, divisions: number): void {
    this.scene.remove(this.grid);
    this.grid.geometry.dispose();
    this.grid = this.makeGrid(size, divisions);
    this.scene.add(this.grid);
    this.requestRender();
  }

  private makeGrid(size: number, divisions: number): GridHelper {
    const grid = new GridHelper(size, divisions, 0x3a5578, 0x243652);
    grid.rotation.x = Math.PI / 2; // GridHelper lies in XZ; the floor is XY (Z up)
    return grid;
  }

  // ---- Listeners --------------------------------------------------------------------------

  /** Layout, view kinds or viewport rectangles changed. */
  onViewsChange(fn: (vps: readonly Viewport[]) => void): () => void {
    this.viewListeners.add(fn);
    return () => this.viewListeners.delete(fn);
  }
  /** Any camera moved (for screen-space overlays). */
  onCameraChange(fn: () => void): () => void {
    this.cameraListeners.add(fn);
    return () => this.cameraListeners.delete(fn);
  }
  /** Called once per frame before drawing. */
  onBeforeRender(fn: () => void): () => void {
    this.beforeRender.add(fn);
    return () => this.beforeRender.delete(fn);
  }
  /** Called before each viewport is drawn (or captured), to set up what differs per view. */
  onViewport(fn: (vp: Viewport) => void): () => void {
    this.viewportListeners.add(fn);
    return () => this.viewportListeners.delete(fn);
  }
  private enterViewport(vp: Viewport): void {
    for (const fn of this.viewportListeners) fn(vp);
  }
  protected viewsChanged(): void {
    for (const fn of this.viewListeners) fn(this.viewports);
    this.cameraChanged();
  }
  /** Cameras moved: those of `vps`, or any of them. */
  protected cameraChanged(vps?: readonly Viewport[]): void {
    for (const fn of this.cameraListeners) fn();
    this.requestRender(vps);
  }

  // ---- Layout and views -------------------------------------------------------------------

  /** Change the layout; `kinds` overrides the default view of each viewport. */
  setLayout(layout: Layout, kinds?: ViewKind[]): void {
    this.layout = layout;
    const defaults = LAYOUT_VIEWS[layout];
    const before = this.viewports;
    this.viewports = defaults.map((d, id) => {
      const kind = kinds?.[id] ?? d;
      const ortho = new OrthographicCamera();
      return {
        id,
        kind,
        rect: { x: 0, y: 0, width: 1, height: 1 },
        own: { center: this.shared.center.clone(), unitsPerPx: this.shared.unitsPerPx },
        q: basisToQuaternion(viewBasis(kind === "free" ? "iso" : kind)),
        // A viewport keeps its projection through layout changes.
        perspective: before[id]?.perspective ?? false,
        distance: before[id]?.distance ?? DEFAULT_DISTANCE,
        ...(before[id]?.section ? { section: before[id]?.section } : {}),
        camera: ortho,
        ortho,
        persp: new PerspectiveCamera(),
      };
    });
    this.layoutRects();
    this.zoomToFit();
  }

  getLayout(): Layout {
    return this.layout;
  }

  getViewports(): readonly Viewport[] {
    return this.viewports;
  }

  /** Switch a viewport to a standard view or iso, animated [VIEW-02]. */
  setView(vp: Viewport, kind: Exclude<ViewKind, "free">, animate = true): void {
    const from = vp.q.clone();
    const to = basisToQuaternion(viewBasis(kind));
    const wasStandard = isStandard(vp.kind);
    if (kind === "iso") {
      const fit = fitFrame(this.bounds(), viewBasis("iso"), vp.rect.width, vp.rect.height);
      vp.own = wasStandard || vp.kind === "free" ? fit : vp.own;
    }
    vp.kind = kind;
    if (!animate || from.angleTo(to) < 1e-6) {
      vp.q.copy(to);
      this.viewsChanged();
      return;
    }
    const start = performance.now();
    const step = () => {
      const t = Math.min(1, (performance.now() - start) / VIEW_ANIMATION_MS);
      const e = t * t * (3 - 2 * t);
      vp.q.slerpQuaternions(from, to, e);
      this.cameraChanged();
      if (t < 1) requestAnimationFrame(step);
      else this.viewsChanged();
    };
    step();
  }

  /** A viewport's camera, to save [VIEW-08]. */
  cameraOf(vp: Viewport): SavedView["camera"] {
    const f = this.frameOf(vp);
    return {
      kind: vp.kind,
      rotation: vp.q.toArray() as Quat,
      center: f.center.toArray() as Vec3,
      unitsPerPx: f.unitsPerPx,
      ...(inPerspective(vp) ? { perspective: true, distance: vp.distance } : {}),
    };
  }

  /** Put a saved camera back in a viewport (a standard view's frame is shared) [VIEW-08]. */
  restoreCamera(vp: Viewport, cam: SavedView["camera"]): void {
    vp.kind = cam.kind;
    vp.q.set(...cam.rotation);
    vp.perspective = cam.perspective ?? false;
    if (cam.distance !== undefined) vp.distance = clampDistance(cam.distance);
    const frame = {
      center: new Vector3(...cam.center),
      unitsPerPx: Math.min(MAX_UNITS_PER_PX, Math.max(MIN_UNITS_PER_PX, cam.unitsPerPx)),
    };
    if (isStandard(cam.kind)) this.shared = frame;
    else vp.own = frame;
    this.viewsChanged();
  }

  frameOf(vp: Viewport): Frame {
    return isStandard(vp.kind) ? this.shared : vp.own;
  }

  basisOf(vp: Viewport): Basis {
    return quaternionToBasis(vp.q);
  }

  protected setFrame(vp: Viewport, frame: Frame): void {
    if (isStandard(vp.kind)) {
      // The standard views share one frame.
      this.shared = frame;
      this.cameraChanged(this.viewports.filter((v) => isStandard(v.kind)));
    } else {
      vp.own = frame;
      this.cameraChanged([vp]);
    }
  }

  pan(vp: Viewport, dx: number, dy: number): void {
    this.setFrame(vp, pan(this.frameOf(vp), this.basisOf(vp), dx, dy));
  }

  /** Zoom by `factor` (> 1 zooms out) about a point in CSS px from the viewport center. */
  zoom(vp: Viewport, factor: number, anchor: { x: number; y: number }): void {
    const f = this.frameOf(vp);
    const next = Math.min(MAX_UNITS_PER_PX, Math.max(MIN_UNITS_PER_PX, f.unitsPerPx * factor));
    this.setFrame(vp, zoomAt(f, this.basisOf(vp), next / f.unitsPerPx, anchor));
  }

  /**
   * Orbit; a standard or iso view becomes a free view first [INPUT-04]. A standard view takes
   * the shared frame as its own; iso already has one.
   */
  orbit(
    vp: Viewport,
    yaw: number,
    pitch: number,
    pivot: Vector3 = this.bounds().getCenter(new Vector3()),
  ): void {
    if (vp.kind !== "free") {
      if (isStandard(vp.kind))
        vp.own = { center: this.shared.center.clone(), unitsPerPx: this.shared.unitsPerPx };
      vp.kind = "free";
      this.viewsChanged();
    }
    const r = orbit(vp.own, vp.q, pivot, yaw, pitch);
    vp.own = r.frame;
    vp.q.copy(r.q);
    this.cameraChanged([vp]);
  }

  /**
   * Draw a viewport in perspective or orthographic [VIEW-01]. Perspective in a standard view
   * switches it to iso first, since standard views are always orthographic.
   */
  setPerspective(vp: Viewport, on: boolean): void {
    if (on && isStandard(vp.kind)) this.setView(vp, "iso");
    vp.perspective = on;
    this.viewsChanged();
  }

  /**
   * Set the perspective viewing distance (model diameters). The plane through the view center
   * keeps its size on screen, so only the amount of perspective changes.
   */
  setDistance(vp: Viewport, distance: number): void {
    const next = clampDistance(distance);
    if (next === vp.distance) return;
    vp.distance = next;
    this.viewsChanged();
  }

  /** Set or clear a viewport's section plane [VIEW-09]. */
  setSection(vp: Viewport, section: SectionPlane | undefined): void {
    if (section) vp.section = section;
    else delete vp.section;
    this.viewsChanged();
  }

  /** One step closer (−1) or farther (+1) [INPUT-17]. */
  stepDistance(vp: Viewport, step: -1 | 1): void {
    this.setDistance(vp, vp.distance * DISTANCE_STEP ** step);
  }

  /** The eye's distance from the view center, in world units, in a perspective view. */
  protected eyeOf(vp: Viewport): number {
    return eyeDistance(vp.distance, this.boundingRadius());
  }

  /**
   * Screen room (px, each side) a viewport's fit leaves round the model for what's drawn
   * outside it: the dimensions, in a standard view. Set by the UI.
   */
  fitPad: (vp: Viewport) => number = () => 0;

  /** Fit `box` in every viewport: one shared frame for the standard views [VIEW-01]. */
  fitBox(box: Box3): void {
    if (box.isEmpty()) return;
    let upp = 0;
    for (const vp of this.viewports) {
      const pad = isStandard(vp.kind) ? this.fitPad(vp) : 0;
      // The pad goes on every side (the standard views share one center, so the model can't
      // shift up and left in all of them), but the model keeps most of the viewport.
      const w = Math.max(vp.rect.width * 0.65, vp.rect.width - 2 * pad);
      const h = Math.max(vp.rect.height * 0.65, vp.rect.height - 2 * pad);
      const b = this.basisOf(vp);
      const f = fitFrame(box, b, w, h);
      // In perspective the near side looks bigger than the center plane the frame measures.
      if (inPerspective(vp)) f.unitsPerPx *= perspectiveFitScale(box, b, f.center, this.eyeOf(vp));
      if (isStandard(vp.kind)) upp = Math.max(upp, f.unitsPerPx);
      else vp.own = f;
    }
    if (upp > 0) this.shared = { center: box.getCenter(new Vector3()), unitsPerPx: upp };
    this.cameraChanged();
  }

  zoomToFit(): void {
    this.fitBox(this.bounds());
  }

  viewportAt(x: number, y: number): Viewport | undefined {
    return this.viewports.find(
      (v) =>
        x >= v.rect.x &&
        x < v.rect.x + v.rect.width &&
        y >= v.rect.y &&
        y < v.rect.y + v.rect.height,
    );
  }

  /** CSS-pixel offset of a canvas point from its viewport's center. */
  anchorIn(vp: Viewport, x: number, y: number): { x: number; y: number } {
    return { x: x - vp.rect.x - vp.rect.width / 2, y: y - vp.rect.y - vp.rect.height / 2 };
  }

  /** The world point under a canvas pixel, on the plane through the frame center. */
  worldAt(vp: Viewport, x: number, y: number): Vector3 {
    return worldAt(this.frameOf(vp), this.basisOf(vp), this.anchorIn(vp, x, y));
  }

  /**
   * The direction of the view ray through a canvas pixel: the view direction, or in perspective
   * from the eye through the point `worldAt` gives.
   */
  rayDir(vp: Viewport, x: number, y: number): Vector3 {
    const b = this.basisOf(vp);
    if (!inPerspective(vp)) return b.dir.clone();
    const f = this.frameOf(vp);
    const eye = f.center.clone().addScaledVector(b.dir, -this.eyeOf(vp));
    return this.worldAt(vp, x, y).sub(eye).normalize();
  }

  /** Project a world point to canvas CSS pixels in a viewport. */
  toScreen(vp: Viewport, p: Vector3): { x: number; y: number } {
    this.updateCamera(vp);
    const v = p.clone().project(vp.camera);
    return {
      x: vp.rect.x + ((v.x + 1) / 2) * vp.rect.width,
      y: vp.rect.y + ((1 - v.y) / 2) * vp.rect.height,
    };
  }

  /** Ray-cast into `objects` at a canvas pixel. */
  raycast(
    x: number,
    y: number,
    objects: Object3D[],
  ): { vp: Viewport; hits: Intersection[] } | undefined {
    const vp = this.viewportAt(x, y);
    if (!vp) return undefined;
    this.updateCamera(vp);
    const ndc = new Vector2(
      ((x - vp.rect.x) / vp.rect.width) * 2 - 1,
      -((y - vp.rect.y) / vp.rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, vp.camera);
    return { vp, hits: this.raycaster.intersectObjects(objects, true) };
  }

  /** The current view state, for tests and saved views. */
  viewState(): {
    shared: { center: number[]; unitsPerPx: number };
    views: {
      kind: ViewKind;
      rect: Rect;
      q: number[];
      unitsPerPx: number;
      perspective: boolean;
      distance: number;
      section?: SectionPlane;
    }[];
  } {
    return {
      shared: { center: this.shared.center.toArray(), unitsPerPx: this.shared.unitsPerPx },
      views: this.viewports.map((v) => ({
        kind: v.kind,
        rect: { ...v.rect },
        q: v.q.toArray(),
        unitsPerPx: this.frameOf(v).unitsPerPx,
        perspective: inPerspective(v),
        distance: v.distance,
        ...(v.section ? { section: v.section } : {}),
      })),
    };
  }

  private resize(): void {
    const r = this.container.getBoundingClientRect();
    this.width = Math.max(1, Math.floor(r.width));
    this.height = Math.max(1, Math.floor(r.height));
    this.renderer.setSize(this.width, this.height, false);
    this.layoutRects();
  }

  protected layoutRects(): void {
    const rects = layoutRects(this.layout, this.width, this.height);
    for (const [i, vp] of this.viewports.entries()) vp.rect = rects[i] ?? vp.rect;
    this.viewsChanged();
  }

  // ---- Rendering --------------------------------------------------------------------------

  /** Schedule one frame (render on demand) drawing `vps`, or every viewport. */
  requestRender(vps?: readonly Viewport[]): void {
    if (vps) for (const vp of vps) this.dirty.add(vp);
    else this.allDirty = true;
    this.scheduleFrame();
  }

  private scheduleFrame(): void {
    if (this.pending) return;
    this.pending = true;
    requestAnimationFrame(() => this.renderNow());
  }

  /** Keep rendering every frame for `ms` (while navigating): each draws what changed. */
  renderContinuously(ms: number): void {
    this.continuousUntil = Math.max(this.continuousUntil, performance.now() + ms);
    this.scheduleFrame();
  }

  protected boundingRadius(): number {
    return this.bounds().getBoundingSphere(new Sphere()).radius;
  }

  updateCamera(vp: Viewport): void {
    const f = this.frameOf(vp);
    const b = this.basisOf(vp);
    if (inPerspective(vp)) {
      // The eye stays put as the view zooms: zoom narrows the field of view instead.
      const cam = vp.persp;
      vp.camera = cam;
      const eye = this.eyeOf(vp);
      const radius = this.boundingRadius();
      const reach = f.center.distanceTo(this.bounds().getCenter(new Vector3())) + radius;
      cam.fov = fieldOfView((vp.rect.height / 2) * f.unitsPerPx, eye);
      cam.aspect = vp.rect.width / Math.max(1, vp.rect.height);
      cam.near = eye / 200;
      cam.far = eye + 2 * reach + 10;
      cam.position.copy(f.center).addScaledVector(b.dir, -eye);
      cam.quaternion.copy(vp.q);
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld(true);
      return;
    }
    const cam = vp.ortho;
    vp.camera = cam;
    const halfW = (vp.rect.width / 2) * f.unitsPerPx;
    const halfH = (vp.rect.height / 2) * f.unitsPerPx;
    const distance = Math.max(1000, this.boundingRadius() * 10);
    cam.left = -halfW;
    cam.right = halfW;
    cam.top = halfH;
    cam.bottom = -halfH;
    cam.near = 0.01;
    cam.far = distance * 2;
    cam.position.copy(f.center).addScaledVector(b.dir, -distance);
    cam.quaternion.copy(vp.q);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
  }

  /**
   * One viewport as a PNG at `scale` × its CSS size, sharper than the screen [OUT-21]. Renders
   * into an offscreen target, so the on-screen frame is untouched.
   */
  capture(vp: Viewport, scale = 2): Promise<Blob> {
    const max = this.renderer.capabilities.maxTextureSize;
    const k = Math.min(scale, max / vp.rect.width, max / vp.rect.height);
    const w = Math.max(1, Math.round(vp.rect.width * k));
    const h = Math.max(1, Math.round(vp.rect.height * k));
    const target = new WebGLRenderTarget(w, h, { samples: 4 });
    target.texture.colorSpace = SRGBColorSpace;
    const pixels = new Uint8Array(w * h * 4);
    try {
      for (const fn of this.beforeRender) fn();
      this.updateCamera(vp);
      this.enterViewport(vp);
      this.renderer.setRenderTarget(target);
      this.renderer.setClearColor(BACKGROUND);
      this.renderer.clear();
      this.renderer.render(this.scene, vp.camera);
      this.renderer.readRenderTargetPixels(target, 0, 0, w, h, pixels);
    } finally {
      this.renderer.setRenderTarget(null);
      target.dispose();
      this.requestRender();
    }
    // WebGL rows run bottom-up.
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return Promise.reject(new Error("No 2-D canvas."));
    const image = ctx.createImageData(w, h);
    const row = w * 4;
    for (let y = 0; y < h; y++)
      image.data.set(pixels.subarray((h - 1 - y) * row, (h - y) * row), y * row);
    ctx.putImageData(image, 0, 0);
    return new Promise((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("The image couldn't be made."))),
        "image/png",
      ),
    );
  }

  private renderNow(): void {
    this.pending = false;
    const t0 = performance.now();
    for (const fn of this.beforeRender) fn();
    const draw = this.allDirty ? this.viewports : this.viewports.filter((v) => this.dirty.has(v));
    this.allDirty = false;
    this.dirty.clear();
    if (!draw.length) {
      if (performance.now() < this.continuousUntil) this.scheduleFrame();
      return;
    }
    this.renderer.info.reset();
    for (const vp of draw) {
      this.updateCamera(vp);
      const { x, y, width, height } = vp.rect;
      const yGl = this.height - y - height; // WebGL origin is bottom-left
      this.renderer.setViewport(x, yGl, width, height);
      this.renderer.setScissor(x, yGl, width, height);
      this.renderer.setClearColor(BACKGROUND);
      this.renderer.clear();
      this.enterViewport(vp);
      this.renderer.render(this.scene, vp.camera);
    }
    this.renderMs += performance.now() - t0;
    this.frames++;
    const now = performance.now();
    if (now - this.statsStart >= 1000) {
      this.onStats?.({
        fps: (this.frames * 1000) / (now - this.statsStart),
        avgRenderMs: this.renderMs / this.frames,
        drawCalls: this.renderer.info.render.calls,
        triangles: this.renderer.info.render.triangles,
      });
      this.frames = 0;
      this.renderMs = 0;
      this.statsStart = now;
    }
    if (now < this.continuousUntil) this.scheduleFrame();
  }
}
