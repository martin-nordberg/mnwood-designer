/**
 * Section caps on screen [VIEW-09] (design §10.8, R-8): each viewport with a section asks the
 * worker for the cut faces of the parts it cuts, and draws each as a flat face in the part's own
 * colour and opacity, with its outline as edges. Caps of one viewport are drawn only in its pass.
 * At most one request is in flight; a change while it runs asks again when it's back.
 */

import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshStandardMaterial,
} from "three";
import type { GeometryClient } from "../geometry/client.ts";
import type { Cap } from "../geometry/sections.ts";
import type { InstId, Model } from "../model/types.ts";
import type { Renderer, Viewport } from "./renderer.ts";
import { EDGE_COLOR, type SceneSync, XRAY_EDGE_COLOR } from "./sceneSync.ts";

interface ViewCaps {
  /** What these caps were made for. */
  key: unknown[];
  group: Group;
  /** World outline segments per part, for snapping. */
  outlines: Map<InstId, Float32Array>;
}

export class SectionCaps {
  private readonly views = new Map<number, ViewCaps>();
  private running = false;
  private again = false;
  private disposed = false;
  private readonly edge = new LineBasicMaterial({ color: EDGE_COLOR });
  private readonly off: () => void;

  constructor(
    private readonly renderer: Renderer,
    private readonly scene: SceneSync,
    private readonly client: GeometryClient,
    private readonly state: () => { model: Model; explode: number; xray: boolean },
  ) {
    this.off = renderer.onViewport((vp) => this.enter(vp));
  }

  /** The cap meshes drawn in a viewport, for picking. */
  meshes(vpId: number): Mesh[] {
    const v = this.views.get(vpId);
    return v ? (v.group.children.filter((c) => c instanceof Mesh) as Mesh[]) : [];
  }

  /** The cut outlines in a viewport, by part, for snapping. */
  outlines(vpId: number): ReadonlyMap<InstId, Float32Array> {
    return this.views.get(vpId)?.outlines ?? new Map();
  }

  /** Bring every viewport's caps in line with its section, the model and the evaluated parts. */
  refresh(): void {
    if (this.disposed) return;
    if (this.running) {
      this.again = true;
      return;
    }
    const { model, explode } = this.state();
    const evaluated = this.client.instances();
    const vps = this.renderer.getViewports();
    for (const id of [...this.views.keys()])
      if (!vps.some((vp) => vp.id === id && vp.section?.on)) this.clear(id);
    const todo = vps.flatMap((vp) => {
      const s = vp.section;
      if (!s?.on) return [];
      const key = [s, model, explode, evaluated];
      const have = this.views.get(vp.id)?.key;
      return have?.every((k, i) => k === key[i]) ? [] : [{ vp, s, key }];
    });
    const next = todo[0];
    if (!next) return;
    this.running = true;
    const { vp, s, key } = next;
    const ids = (s.scope ?? Object.keys(model.instances)).filter(
      (id) => model.instances[id]?.visible,
    );
    this.client
      .sectionCaps({ normal: s.normal, point: s.point, ids, explode })
      .then((caps) => {
        if (!this.disposed && vp.section === s) this.show(vp, key, caps);
      })
      .catch(() => undefined)
      .finally(() => {
        this.running = false;
        // More viewports, or a change while this one ran.
        if (todo.length > 1 || this.again) {
          this.again = false;
          this.refresh();
        }
      });
  }

  private show(vp: Viewport, key: unknown[], caps: Cap[]): void {
    this.clear(vp.id);
    const group = new Group();
    group.name = "section-caps";
    group.visible = false;
    const outlines = new Map<InstId, Float32Array>();
    for (const cap of caps) {
      const g = new BufferGeometry();
      g.setAttribute("position", new BufferAttribute(cap.positions, 3));
      g.setIndex(new BufferAttribute(cap.indices, 1));
      g.computeBoundingSphere();
      const material = new MeshStandardMaterial({
        flatShading: true,
        roughness: 0.9,
        metalness: 0,
        side: DoubleSide,
        // Behind the outline and, where the plane lies on a face, behind that face.
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 2,
      });
      const mesh = new Mesh(g, material);
      mesh.userData = { instId: cap.instId, cap: true };
      const lg = new BufferGeometry();
      lg.setAttribute("position", new BufferAttribute(cap.outline, 3));
      const lines = new LineSegments(lg, this.edge);
      lines.userData = { instId: cap.instId };
      group.add(mesh, lines);
      outlines.set(cap.instId, cap.outline);
    }
    this.views.set(vp.id, { key, group, outlines });
    this.renderer.scene.add(group);
    this.renderer.requestRender([vp]);
  }

  /** Show only this viewport's caps, coloured as their parts are now. */
  private enter(vp: Viewport): void {
    for (const [id, v] of this.views) {
      const visible = id === vp.id && vp.section?.on === true;
      v.group.visible = visible;
      if (!visible) continue;
      this.edge.color.copy(this.state().xray ? XRAY_EDGE_COLOR : EDGE_COLOR);
      for (const c of v.group.children) {
        const obj = this.scene.objects.get(c.userData.instId as InstId);
        c.visible = obj?.mesh.visible ?? false;
        if (!(c instanceof Mesh) || !obj) continue;
        const m = c.material as MeshStandardMaterial;
        const part = obj.material;
        m.color.copy(part.color);
        m.emissive.copy(part.emissive);
        if (m.transparent !== part.transparent) m.needsUpdate = true;
        m.transparent = part.transparent;
        m.opacity = part.opacity;
        m.depthWrite = part.depthWrite;
      }
    }
  }

  private clear(vpId: number): void {
    const v = this.views.get(vpId);
    if (!v) return;
    this.renderer.scene.remove(v.group);
    for (const c of v.group.children) {
      (c as Mesh).geometry.dispose();
      if (c instanceof Mesh) (c.material as MeshStandardMaterial).dispose();
    }
    this.views.delete(vpId);
  }

  dispose(): void {
    this.disposed = true;
    for (const id of [...this.views.keys()]) this.clear(id);
    this.off();
    this.edge.dispose();
  }
}
