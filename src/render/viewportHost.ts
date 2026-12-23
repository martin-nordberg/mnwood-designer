/**
 * One WebGL canvas drawing several scissored viewports [UI-06, UI-12]. Standard views share one
 * drafting frame; iso and orbited ("free") views keep their own. Renders on demand.
 * See docs/design.md §10.
 */

import {
  AmbientLight,
  Box3,
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  EdgesGeometry,
  GridHelper,
  Group,
  LineBasicMaterial,
  LineSegments,
  type Matrix4,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  type Quaternion,
  Raycaster,
  Scene,
  Sphere,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { acceleratedRaycast, computeBoundsTree, disposeBoundsTree } from "three-mesh-bvh";
import {
  type Basis,
  basisToQuaternion,
  type Frame,
  fitFrame,
  isStandard,
  orbit,
  pan,
  quaternionToBasis,
  type ViewKind,
  viewBasis,
  zoomAt,
} from "./views.ts";

BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
Mesh.prototype.raycast = acceleratedRaycast;

export type Layout = "single" | "side" | "quad";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Viewport {
  id: number;
  kind: ViewKind;
  rect: Rect;
  /** Own frame and orientation, used by iso and free views. */
  own: Frame;
  q: Quaternion;
  camera: OrthographicCamera;
}

export interface PartInput {
  id: string;
  name: string;
  positions: Float32Array;
  indices: Uint32Array;
  tags?: Uint16Array;
  color: string;
  matrix?: Matrix4;
}

export interface Hit {
  partId: string;
  partName: string;
  tag: number;
  point: Vector3;
  viewport: Viewport;
}

export interface FrameStats {
  fps: number;
  avgRenderMs: number;
  drawCalls: number;
  triangles: number;
}

const LAYOUT_VIEWS: Record<Layout, ViewKind[]> = {
  single: ["front"],
  side: ["front", "right"],
  quad: ["top", "iso", "front", "right"], // third-angle: top above front, right beside it
};

const BACKGROUND = new Color("#16233a");
const ACTIVE_BORDER = "#6fa8dc";
const SELECT_COLOR = new Color("#6fa8dc");
const HOVER_EMISSIVE = new Color("#2a4a70");

export class ViewportHost {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  private readonly parts = new Group();
  private readonly raycaster = new Raycaster();
  private viewports: Viewport[] = [];
  private shared: Frame = { center: new Vector3(), unitsPerPx: 0.05 };
  private layout: Layout = "quad";
  private width = 1;
  private height = 1;
  private pending = false;
  private hovered: Mesh | undefined;
  private selected: Mesh | undefined;
  private readonly resizeObserver: ResizeObserver;
  private frames = 0;
  private renderMs = 0;
  private statsStart = performance.now();
  private continuousUntil = 0;
  private readonly geometries = new Map<
    Float32Array,
    { geometry: BufferGeometry; edges: BufferGeometry }
  >();
  private readonly edgeMaterial = new LineBasicMaterial({ color: 0x101820 });
  private bounds = new Box3(new Vector3(0, 0, 0), new Vector3(24, 24, 24));
  private boundingRadius = 24;
  onStats?: (s: FrameStats) => void;
  onLayoutChange?: (viewports: readonly Viewport[]) => void;

  constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly container: HTMLElement,
  ) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2)); // [NFR-11]
    this.renderer.setScissorTest(true);
    this.renderer.info.autoReset = false;

    this.scene.add(new AmbientLight(0xffffff, 1.1));
    const key = new DirectionalLight(0xffffff, 1.6);
    key.position.set(1, -2, 3);
    const fill = new DirectionalLight(0xffffff, 0.6);
    fill.position.set(-2, 1, 1);
    this.scene.add(key, fill, this.parts);

    const grid = new GridHelper(96, 96, 0x3a5578, 0x243652);
    grid.rotation.x = Math.PI / 2; // GridHelper lies in XZ; ours is the floor (XY) [VIEW-04]
    this.scene.add(grid);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.setLayout("quad");
    this.resize();
  }

  dispose(): void {
    this.resizeObserver.disconnect();
    this.clearParts();
    this.renderer.dispose();
  }

  // ---- Parts ---------------------------------------------------------------------------------

  setParts(inputs: readonly PartInput[]): void {
    this.clearParts();
    for (const p of inputs) {
      const g = this.geometryFor(p.positions, p.indices);
      const material = new MeshStandardMaterial({
        color: p.color,
        flatShading: true,
        roughness: 0.8,
      });
      const mesh = new Mesh(g.geometry, material);
      mesh.userData = { id: p.id, name: p.name, tags: p.tags };
      mesh.add(new LineSegments(g.edges, this.edgeMaterial));
      if (p.matrix) {
        mesh.matrixAutoUpdate = false;
        mesh.matrix.copy(p.matrix);
      }
      this.parts.add(mesh);
    }
    this.parts.updateMatrixWorld(true);
    this.updateBounds();
    this.zoomToFit();
  }

  /** Swap one part's geometry (after an edit). Geometry is shared by identical arrays. */
  replaceGeometry(
    partId: string,
    positions: Float32Array,
    indices: Uint32Array,
    tags?: Uint16Array,
  ): void {
    const mesh = this.meshById(partId);
    if (!mesh) return;
    const g = this.geometryFor(positions, indices);
    mesh.geometry = g.geometry;
    (mesh.children[0] as LineSegments).geometry = g.edges;
    mesh.userData.tags = tags;
    this.requestRender();
  }

  /** Free geometries no part uses any more. */
  collectGeometry(): void {
    const used = new Set<BufferGeometry>();
    for (const c of this.parts.children) used.add((c as Mesh).geometry);
    for (const [key, g] of this.geometries) {
      if (used.has(g.geometry)) continue;
      g.geometry.disposeBoundsTree?.();
      g.geometry.dispose();
      g.edges.dispose();
      this.geometries.delete(key);
    }
  }

  private geometryFor(positions: Float32Array, indices: Uint32Array) {
    let g = this.geometries.get(positions);
    if (!g) {
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new BufferAttribute(positions, 3));
      geometry.setIndex(new BufferAttribute(indices, 1));
      geometry.computeVertexNormals();
      geometry.computeBoundsTree();
      g = { geometry, edges: new EdgesGeometry(geometry, 20) };
      this.geometries.set(positions, g);
    }
    return g;
  }

  private clearParts(): void {
    for (const child of [...this.parts.children]) {
      ((child as Mesh).material as MeshStandardMaterial).dispose();
      this.parts.remove(child);
    }
    this.collectGeometry();
    this.hovered = undefined;
    this.selected = undefined;
  }

  /** Model bounds, cached until the parts change. */
  modelBounds(): Box3 {
    return this.bounds.clone();
  }

  private updateBounds(): void {
    const box = new Box3().setFromObject(this.parts);
    this.bounds = box.isEmpty() ? new Box3(new Vector3(0, 0, 0), new Vector3(24, 24, 24)) : box;
    this.boundingRadius = this.bounds.getBoundingSphere(new Sphere()).radius;
  }

  // ---- Layout and views ----------------------------------------------------------------------

  setLayout(layout: Layout): void {
    this.layout = layout;
    this.viewports = LAYOUT_VIEWS[layout].map((kind, id) => ({
      id,
      kind,
      rect: { x: 0, y: 0, width: 1, height: 1 },
      own: { center: this.shared.center.clone(), unitsPerPx: this.shared.unitsPerPx },
      q: basisToQuaternion(viewBasis(kind === "free" ? "iso" : kind)),
      camera: new OrthographicCamera(),
    }));
    this.layoutRects();
    this.zoomToFit();
  }

  getLayout(): Layout {
    return this.layout;
  }

  /** Snapshot of the view state, for tests and the spike page. */
  debugState(): {
    shared: { center: number[]; unitsPerPx: number };
    views: { kind: ViewKind; q: number[] }[];
  } {
    return {
      shared: { center: this.shared.center.toArray(), unitsPerPx: this.shared.unitsPerPx },
      views: this.viewports.map((v) => ({ kind: v.kind, q: v.q.toArray() })),
    };
  }

  getViewports(): readonly Viewport[] {
    return this.viewports;
  }

  /** Switch a viewport to a standard view or iso, with a short animation [VIEW-02]. */
  setView(vp: Viewport, kind: Exclude<ViewKind, "free">): void {
    const from = vp.q.clone();
    const to = basisToQuaternion(viewBasis(kind));
    if (kind === "iso")
      vp.own = {
        center: this.modelBounds().getCenter(new Vector3()),
        unitsPerPx: vp.own.unitsPerPx,
      };
    vp.kind = kind;
    const start = performance.now();
    const duration = 200;
    const step = () => {
      const t = Math.min(1, (performance.now() - start) / duration);
      const e = t * t * (3 - 2 * t);
      vp.q.slerpQuaternions(from, to, e);
      this.requestRender();
      if (t < 1) requestAnimationFrame(step);
      else this.onLayoutChange?.(this.viewports);
    };
    step();
  }

  frameOf(vp: Viewport): Frame {
    return isStandard(vp.kind) ? this.shared : vp.own;
  }

  basisOf(vp: Viewport): Basis {
    return quaternionToBasis(vp.q);
  }

  private setFrame(vp: Viewport, frame: Frame): void {
    if (isStandard(vp.kind)) this.shared = frame;
    else vp.own = frame;
    this.requestRender();
  }

  pan(vp: Viewport, dx: number, dy: number): void {
    this.setFrame(vp, pan(this.frameOf(vp), this.basisOf(vp), dx, dy));
  }

  zoom(vp: Viewport, factor: number, anchor: { x: number; y: number }): void {
    const f = this.frameOf(vp);
    const clamped = Math.min(50, Math.max(1e-4, f.unitsPerPx * factor)) / f.unitsPerPx;
    this.setFrame(vp, zoomAt(f, this.basisOf(vp), clamped, anchor));
  }

  /** Orbit; a standard view becomes a free view first [INPUT-04]. */
  orbit(vp: Viewport, yaw: number, pitch: number): void {
    if (isStandard(vp.kind)) {
      vp.own = { center: this.shared.center.clone(), unitsPerPx: this.shared.unitsPerPx };
      vp.kind = "free";
      this.onLayoutChange?.(this.viewports);
    }
    const pivot = this.orbitPivot();
    const r = orbit(vp.own, vp.q, pivot, yaw, pitch);
    vp.own = r.frame;
    vp.q.copy(r.q);
    this.requestRender();
  }

  /** Selection center if anything is selected, otherwise the model's center. */
  orbitPivot(): Vector3 {
    const box = this.selected ? new Box3().setFromObject(this.selected) : this.modelBounds();
    return box.getCenter(new Vector3());
  }

  zoomToFit(): void {
    const box = this.modelBounds();
    let upp = 0;
    for (const vp of this.viewports) {
      const f = fitFrame(box, this.basisOf(vp), vp.rect.width, vp.rect.height);
      if (isStandard(vp.kind)) upp = Math.max(upp, f.unitsPerPx);
      else vp.own = f;
    }
    if (upp > 0) this.shared = { center: box.getCenter(new Vector3()), unitsPerPx: upp };
    this.requestRender();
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

  private resize(): void {
    const r = this.container.getBoundingClientRect();
    this.width = Math.max(1, Math.floor(r.width));
    this.height = Math.max(1, Math.floor(r.height));
    this.renderer.setSize(this.width, this.height, false);
    this.layoutRects();
    this.requestRender();
  }

  private layoutRects(): void {
    const w = this.width;
    const h = this.height;
    const gap = 2;
    const rects: Rect[] =
      this.layout === "single"
        ? [{ x: 0, y: 0, width: w, height: h }]
        : this.layout === "side"
          ? [
              { x: 0, y: 0, width: Math.floor(w / 2) - gap / 2, height: h },
              {
                x: Math.ceil(w / 2) + gap / 2,
                y: 0,
                width: Math.floor(w / 2) - gap / 2,
                height: h,
              },
            ]
          : [0, 1, 2, 3].map((i) => {
              const col = i % 2;
              const row = Math.floor(i / 2);
              const cw = Math.floor(w / 2) - gap / 2;
              const ch = Math.floor(h / 2) - gap / 2;
              return { x: col ? w - cw : 0, y: row ? h - ch : 0, width: cw, height: ch };
            });
    this.viewports.forEach((vp, i) => {
      vp.rect = rects[i] ?? vp.rect;
    });
    this.onLayoutChange?.(this.viewports);
  }

  // ---- Picking -------------------------------------------------------------------------------

  /** Pick the nearest part at a CSS-pixel position in the canvas. */
  pick(x: number, y: number): Hit | undefined {
    const vp = this.viewportAt(x, y);
    if (!vp) return undefined;
    this.updateCamera(vp);
    const ndc = new Vector2(
      ((x - vp.rect.x) / vp.rect.width) * 2 - 1,
      -((y - vp.rect.y) / vp.rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, vp.camera);
    (this.raycaster as Raycaster & { firstHitOnly?: boolean }).firstHitOnly = true;
    const hit = this.raycaster.intersectObjects(this.parts.children, false)[0];
    if (!hit?.face) return undefined;
    const mesh = hit.object as Mesh;
    const tags = mesh.userData.tags as Uint16Array | undefined;
    const triangle = hit.faceIndex ?? 0;
    return {
      partId: mesh.userData.id as string,
      partName: mesh.userData.name as string,
      tag: tags?.[triangle] ?? 0,
      point: hit.point,
      viewport: vp,
    };
  }

  setHovered(partId: string | undefined): void {
    const mesh = this.meshById(partId);
    if (mesh === this.hovered) return;
    if (this.hovered) (this.hovered.material as MeshStandardMaterial).emissive.set(0x000000);
    this.hovered = mesh;
    if (mesh && mesh !== this.selected)
      (mesh.material as MeshStandardMaterial).emissive.copy(HOVER_EMISSIVE);
    this.requestRender();
  }

  setSelected(partId: string | undefined): void {
    const mesh = this.meshById(partId);
    if (this.selected) {
      const m = this.selected.material as MeshStandardMaterial;
      m.color.set(this.selected.userData.baseColor ?? m.color);
    }
    this.selected = mesh;
    if (mesh) {
      const m = mesh.material as MeshStandardMaterial;
      mesh.userData.baseColor ??= m.color.clone();
      m.color.copy(SELECT_COLOR);
      m.emissive.set(0x000000);
    }
    this.requestRender();
  }

  private meshById(id: string | undefined): Mesh | undefined {
    if (!id) return undefined;
    return this.parts.children.find((c) => c.userData.id === id) as Mesh | undefined;
  }

  // ---- Rendering -----------------------------------------------------------------------------

  /** Schedule one frame (render on demand). */
  requestRender(): void {
    if (this.pending) return;
    this.pending = true;
    requestAnimationFrame(() => this.renderNow());
  }

  /** Keep rendering every frame for `ms` (used to measure frame rate while navigating). */
  renderContinuously(ms: number): void {
    this.continuousUntil = Math.max(this.continuousUntil, performance.now() + ms);
    this.requestRender();
  }

  private updateCamera(vp: Viewport): void {
    const f = this.frameOf(vp);
    const b = this.basisOf(vp);
    const cam = vp.camera;
    const halfW = (vp.rect.width / 2) * f.unitsPerPx;
    const halfH = (vp.rect.height / 2) * f.unitsPerPx;
    const distance = Math.max(1000, this.boundingRadius * 10);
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

  private renderNow(): void {
    this.pending = false;
    const t0 = performance.now();
    this.renderer.info.reset();
    for (const vp of this.viewports) {
      this.updateCamera(vp);
      const { x, y, width, height } = vp.rect;
      const yGl = this.height - y - height; // WebGL origin is bottom-left
      this.renderer.setViewport(x, yGl, width, height);
      this.renderer.setScissor(x, yGl, width, height);
      this.renderer.setClearColor(BACKGROUND);
      this.renderer.clear();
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
    if (now < this.continuousUntil) this.requestRender();
  }
}

export { ACTIVE_BORDER };
