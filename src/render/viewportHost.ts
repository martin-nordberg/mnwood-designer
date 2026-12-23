/**
 * Phase 0 spike host: the Renderer plus a simple part list with picking, hover and selection.
 * Used by ?spike=viewport and ?spike=bench. The app uses Renderer with scene sync instead.
 */

import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  Color,
  EdgesGeometry,
  LineBasicMaterial,
  LineSegments,
  type Matrix4,
  Mesh,
  MeshStandardMaterial,
  Vector3,
} from "three";
import { acceleratedRaycast, computeBoundsTree, disposeBoundsTree } from "three-mesh-bvh";
import { Renderer, type Viewport } from "./renderer.ts";
import type { ViewKind } from "./views.ts";

export type { FrameStats, Layout, Rect, Viewport } from "./renderer.ts";

BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
Mesh.prototype.raycast = acceleratedRaycast;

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

const SELECT_COLOR = new Color("#6fa8dc");
const HOVER_EMISSIVE = new Color("#2a4a70");

export class ViewportHost extends Renderer {
  private hovered: Mesh | undefined;
  private selected: Mesh | undefined;
  private readonly geometries = new Map<
    Float32Array,
    { geometry: BufferGeometry; edges: BufferGeometry }
  >();
  private readonly edgeMaterial = new LineBasicMaterial({ color: 0x101820 });
  private partBounds = new Box3(new Vector3(0, 0, 0), new Vector3(24, 24, 24));

  constructor(canvas: HTMLCanvasElement, container: HTMLElement) {
    super(canvas, container);
    this.bounds = () => this.partBounds.clone();
  }

  override dispose(): void {
    this.clearParts();
    super.dispose();
  }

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
      this.world.add(mesh);
    }
    this.world.updateMatrixWorld(true);
    const box = new Box3().setFromObject(this.world);
    this.partBounds = box.isEmpty() ? new Box3(new Vector3(0, 0, 0), new Vector3(24, 24, 24)) : box;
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
    for (const c of this.world.children) used.add((c as Mesh).geometry);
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
    for (const child of [...this.world.children]) {
      ((child as Mesh).material as MeshStandardMaterial).dispose();
      this.world.remove(child);
    }
    this.collectGeometry();
    this.hovered = undefined;
    this.selected = undefined;
  }

  modelBounds(): Box3 {
    return this.partBounds.clone();
  }

  /** Snapshot of the view state, for tests and the spike page. */
  debugState(): {
    shared: { center: number[]; unitsPerPx: number };
    views: { kind: ViewKind; q: number[] }[];
  } {
    const s = this.viewState();
    return { shared: s.shared, views: s.views.map((v) => ({ kind: v.kind, q: v.q })) };
  }

  /** Orbit around the selection's center if anything is selected [INPUT-04]. */
  override orbit(vp: Viewport, yaw: number, pitch: number): void {
    const box = this.selected ? new Box3().setFromObject(this.selected) : this.modelBounds();
    super.orbit(vp, yaw, pitch, box.getCenter(new Vector3()));
  }

  pick(x: number, y: number): Hit | undefined {
    const r = this.raycast(x, y, this.world.children);
    (this.raycaster as typeof this.raycaster & { firstHitOnly?: boolean }).firstHitOnly = true;
    const hit = r?.hits.find((h) => h.object instanceof Mesh);
    if (!r || !hit?.face) return undefined;
    const mesh = hit.object as Mesh;
    const tags = mesh.userData.tags as Uint16Array | undefined;
    return {
      partId: mesh.userData.id as string,
      partName: mesh.userData.name as string,
      tag: tags?.[hit.faceIndex ?? 0] ?? 0,
      point: hit.point,
      viewport: r.vp,
    };
  }

  setHovered(hit: Hit | undefined): void {
    this.hoverPart(hit?.partId);
  }

  setSelected(hit: Hit | undefined): void {
    this.selectPart(hit?.partId);
  }

  hoverPart(partId: string | undefined): void {
    const mesh = this.meshById(partId);
    if (mesh === this.hovered) return;
    if (this.hovered) (this.hovered.material as MeshStandardMaterial).emissive.set(0x000000);
    this.hovered = mesh;
    if (mesh && mesh !== this.selected)
      (mesh.material as MeshStandardMaterial).emissive.copy(HOVER_EMISSIVE);
    this.requestRender();
  }

  selectPart(partId: string | undefined): void {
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
    return this.world.children.find((c) => c.userData.id === id) as Mesh | undefined;
  }
}
