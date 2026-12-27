/**
 * The translucent section plane drawn on request [VIEW-09] (design §10.8): while the badge is
 * hovered, or by the Section tool as a preview. One per viewport, drawn only in that viewport's
 * pass, sized to the given bounds.
 */

import {
  type Box3,
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineLoop,
  Mesh,
  MeshBasicMaterial,
  Sphere,
  Vector3,
} from "three";
import { planeBasis } from "../geometry/sections.ts";
import type { Vec3 } from "../model/types.ts";
import type { Renderer, Viewport } from "./renderer.ts";

const COLOR = new Color("#6fb3ff");

export interface ShownPlane {
  normal: Vec3;
  point: Vec3;
  /** What the plane is sized to. */
  bounds: Box3;
}

export class SectionVisual {
  private readonly groups = new Map<number, Group>();
  private readonly fill = new MeshBasicMaterial({
    color: COLOR,
    transparent: true,
    opacity: 0.16,
    side: DoubleSide,
    depthWrite: false,
  });
  private readonly line = new LineBasicMaterial({ color: COLOR, transparent: true, opacity: 0.8 });
  private readonly off: () => void;

  constructor(private readonly renderer: Renderer) {
    this.off = renderer.onViewport((vp) => this.enter(vp));
  }

  /** Show `plane` in viewport `vpId`, or hide it. */
  show(vpId: number, plane: ShownPlane | undefined): void {
    this.clear(vpId);
    if (plane) {
      const g = build(plane, this.fill, this.line);
      g.visible = false;
      this.groups.set(vpId, g);
      this.renderer.overlay.add(g);
    }
    this.renderer.requestRender();
  }

  shown(vpId: number): boolean {
    return this.groups.has(vpId);
  }

  private enter(vp: Viewport): void {
    for (const [id, g] of this.groups) g.visible = id === vp.id;
  }

  private clear(vpId: number): void {
    const g = this.groups.get(vpId);
    if (!g) return;
    this.renderer.overlay.remove(g);
    for (const c of g.children) (c as Mesh).geometry.dispose();
    this.groups.delete(vpId);
  }

  dispose(): void {
    for (const id of [...this.groups.keys()]) this.clear(id);
    this.off();
    this.fill.dispose();
    this.line.dispose();
  }
}

/** A square on the plane, centered where the bounds' center projects, a little larger than them. */
function build(p: ShownPlane, fill: MeshBasicMaterial, line: LineBasicMaterial): Group {
  const n = new Vector3(...p.normal).normalize();
  const origin = new Vector3(...p.point);
  const sphere = p.bounds.getBoundingSphere(new Sphere());
  const c = sphere.center.clone();
  c.addScaledVector(n, -n.dot(c.clone().sub(origin)));
  const r = Math.max(sphere.radius * 1.1, 1e-3);
  const { u, v } = planeBasis(p.normal);
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([a = 0, b = 0]) =>
    c
      .clone()
      .addScaledVector(u, a * r)
      .addScaledVector(v, b * r),
  );
  const positions = corners.flatMap((q) => q.toArray());
  const quad = new BufferGeometry();
  quad.setAttribute("position", new Float32BufferAttribute(positions, 3));
  quad.setIndex([0, 1, 2, 0, 2, 3]);
  const outline = new BufferGeometry();
  outline.setAttribute("position", new Float32BufferAttribute(positions, 3));
  const g = new Group();
  g.name = "section-plane";
  const mesh = new Mesh(quad, fill);
  mesh.renderOrder = 6;
  const loop = new LineLoop(outline, line);
  loop.renderOrder = 6;
  g.add(mesh, loop);
  return g;
}
