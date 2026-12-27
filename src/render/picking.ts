/**
 * Picking (design §10.4) [SEL-10, SEL-12, SEL-20, INPUT-11]: the part and face under a pixel from
 * a BVH ray cast and the triangle's tag; edges by screen distance to the feature-edge segments;
 * repeated clicks on one spot step through stacked parts. In a view with a section plane, what is
 * cut away can't be picked, and a cut face picks its part [VIEW-09].
 */

import { Mesh, Raycaster, Vector2, Vector3 } from "three";
import { acceleratedRaycast } from "three-mesh-bvh";
import type { GeometryClient } from "../geometry/client.ts";
import type { TagInfo } from "../geometry/tags.ts";
import { AXES, bodySize, edgeName, faceOf } from "../model/transforms.ts";
import type { EdgeName, FaceName, InstId, Model } from "../model/types.ts";
import type { Renderer, Viewport } from "./renderer.ts";
import type { SceneSync } from "./sceneSync.ts";
import { isCutAway } from "./section.ts";

Mesh.prototype.raycast = acceleratedRaycast;

export interface PartHit {
  instId: InstId;
  /** World point. */
  point: Vector3;
  /** World normal of the triangle, facing the viewer. */
  normal: Vector3;
  tag: number;
  info?: TagInfo;
  /** The blank face under the pointer, when the triangle belongs to one. */
  face?: FaceName;
  vp: Viewport;
  /** Distance along the ray. */
  distance: number;
}

export interface EdgeHit {
  instId: InstId;
  /** World endpoints of the segment. */
  a: Vector3;
  b: Vector3;
  /** The box edge, when the segment lies on one. */
  edge?: EdgeName;
  /** Screen distance in CSS px. */
  px: number;
}

/** Edge pick radius in CSS px (design §10.4). */
export const EDGE_PICK_PX = 6;

export class Picker {
  private last: { x: number; y: number; ids: InstId[]; index: number } | undefined;
  private readonly raycaster = new Raycaster();
  /** The cut faces drawn in a viewport [VIEW-09]. */
  caps?: (vpId: number) => Mesh[];

  constructor(
    private readonly renderer: Renderer,
    private readonly scene: SceneSync,
    private readonly client: GeometryClient | undefined,
    private readonly model: () => Model,
  ) {
    (this.raycaster as Raycaster & { firstHitOnly?: boolean }).firstHitOnly = true;
  }

  /** Every visible part under the pixel, nearest first (one hit per part). */
  hits(x: number, y: number): PartHit[] {
    const vp = this.renderer.viewportAt(x, y);
    if (!vp) return [];
    this.renderer.updateCamera(vp);
    const ndc = new Vector2(
      ((x - vp.rect.x) / vp.rect.width) * 2 - 1,
      -((y - vp.rect.y) / vp.rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, vp.camera);
    const meshes = [...this.scene.objects.values()]
      .filter((o) => o.mesh.visible)
      .map((o) => o.mesh);
    // A section: every hit along the ray, to skip those on the cut-away side.
    const section = vp.section?.on ? vp.section : undefined;
    const caps = section ? (this.caps?.(vp.id) ?? []) : [];
    const ray = this.raycaster as Raycaster & { firstHitOnly?: boolean };
    ray.firstHitOnly = !section;
    const found = this.raycaster.intersectObjects([...meshes, ...caps], false);
    ray.firstHitOnly = true;
    const out: PartHit[] = [];
    for (const h of found.sort((a, b) => a.distance - b.distance)) {
      const instId = h.object.userData.instId as InstId | undefined;
      if (!instId || out.some((o) => o.instId === instId) || !h.face) continue;
      if (h.object.userData.cap) {
        // The cut face: its part, facing the viewer, no named face.
        if (!this.scene.objects.get(instId)?.mesh.visible) continue;
        const normal = h.face.normal.clone().transformDirection(h.object.matrixWorld);
        if (normal.dot(this.raycaster.ray.direction) > 0) normal.negate();
        out.push({ instId, point: h.point.clone(), normal, tag: 0, vp, distance: h.distance });
        continue;
      }
      if (isCutAway(section, instId, h.point, 1e-6)) continue;
      const obj = this.scene.objects.get(instId);
      const tag = obj?.tags?.[sourceTriangle(h.object as Mesh, h.faceIndex ?? 0)] ?? 0;
      const info = this.tagInfo(instId, tag);
      const normal = h.face.normal.clone().transformDirection(h.object.matrixWorld);
      if (normal.dot(this.raycaster.ray.direction) > 0) normal.negate();
      out.push({
        instId,
        point: h.point.clone(),
        normal,
        tag,
        info,
        face:
          info?.kind === "face"
            ? info.face
            : obj?.tags
              ? undefined
              : this.blankFace(instId, h.point),
        vp,
        distance: h.distance,
      });
    }
    return out.sort((a, b) => a.distance - b.distance);
  }

  /** The nearest part under the pixel. */
  pick(x: number, y: number): PartHit | undefined {
    return this.hits(x, y)[0];
  }

  /**
   * A click: the nearest part, or the next one behind it when the same spot is clicked again
   * [SEL-20]. `radius` is the jitter allowance in CSS px.
   */
  click(x: number, y: number, radius = 4): PartHit | undefined {
    const hits = this.hits(x, y);
    const ids = hits.map((h) => h.instId);
    const same =
      this.last &&
      Math.hypot(x - this.last.x, y - this.last.y) <= radius &&
      ids.length === this.last.ids.length &&
      ids.every((id, i) => id === this.last?.ids[i]);
    const index = same && this.last ? (this.last.index + 1) % Math.max(1, ids.length) : 0;
    this.last = { x, y, ids, index };
    return hits[index];
  }

  /** The feature edge nearest the pixel within `maxPx`, on the parts near the pointer. */
  edgeAt(
    x: number,
    y: number,
    maxPx = EDGE_PICK_PX,
    only?: ReadonlySet<InstId>,
  ): EdgeHit | undefined {
    const vp = this.renderer.viewportAt(x, y);
    if (!vp) return undefined;
    // Candidates: parts under the pointer or a few pixels around it (edges sit on silhouettes).
    const ids = new Set<InstId>();
    for (const [dx, dy] of [
      [0, 0],
      [maxPx, 0],
      [-maxPx, 0],
      [0, maxPx],
      [0, -maxPx],
    ] as const)
      for (const h of this.hits(x + dx, y + dy)) if (!only || only.has(h.instId)) ids.add(h.instId);
    let best: EdgeHit | undefined;
    const a = new Vector3();
    const b = new Vector3();
    for (const id of ids) {
      const obj = this.scene.objects.get(id);
      const pos = obj?.edges.geometry.getAttribute("position");
      if (!obj || !pos) continue;
      const m = obj.mesh.matrixWorld;
      const section = vp.section;
      for (let i = 0; i + 1 < pos.count; i += 2) {
        a.fromBufferAttribute(pos, i).applyMatrix4(m);
        b.fromBufferAttribute(pos, i + 1).applyMatrix4(m);
        if (isCutAway(section, id, a) && isCutAway(section, id, b)) continue;
        const sa = this.renderer.toScreen(vp, a);
        const sb = this.renderer.toScreen(vp, b);
        const px = segmentDistance(x, y, sa, sb);
        if (px <= maxPx && (!best || px < best.px - 0.01)) {
          const la = new Vector3().fromBufferAttribute(pos, i);
          const lb = new Vector3().fromBufferAttribute(pos, i + 1);
          if (obj.geometryKey.startsWith("blank:")) {
            // The stand-in box is a unit cube scaled by the body size.
            const def = this.def(id);
            if (def) {
              const [l, w, t] = bodySize(def);
              la.multiply(new Vector3(l, w, t));
              lb.multiply(new Vector3(l, w, t));
            }
          }
          best = { instId: id, a: a.clone(), b: b.clone(), edge: this.boxEdge(id, la, lb), px };
        }
      }
    }
    return best;
  }

  private def(instId: InstId) {
    const m = this.model();
    const inst = m.instances[instId];
    return inst ? m.definitions[inst.defId] : undefined;
  }

  private tagInfo(instId: InstId, tag: number): TagInfo | undefined {
    const part = this.client?.partOf(instId);
    return part?.tagTable[tag];
  }

  /** For the stand-in box: the face from the hit point's position in the local frame. */
  private blankFace(instId: InstId, world: Vector3): FaceName | undefined {
    const obj = this.scene.objects.get(instId);
    if (!obj) return undefined;
    const local = world.clone().applyMatrix4(obj.mesh.matrixWorld.clone().invert());
    let bestFace: FaceName | undefined;
    let bestD = Number.POSITIVE_INFINITY;
    for (const [k, axis] of AXES.entries()) {
      const v = local.getComponent(k);
      for (const [d, sign] of [
        [Math.abs(v), -1],
        [Math.abs(1 - v), 1],
      ] as const)
        if (d < bestD) {
          bestD = d;
          bestFace = faceOf(axis, sign);
        }
    }
    return bestFace;
  }

  /** The box edge a local segment lies on: parallel to one axis, at the extremes of the others. */
  private boxEdge(instId: InstId, a: Vector3, b: Vector3): EdgeName | undefined {
    const def = this.def(instId);
    if (!def || def.kind === "cylinder") return undefined;
    const size = bodySize(def);
    const eps = 1e-4 * Math.max(...size);
    const d = b.clone().sub(a);
    const along = AXES.findIndex((_, k) => Math.abs(d.getComponent(k)) > eps);
    if (along < 0 || AXES.some((_, k) => k !== along && Math.abs(d.getComponent(k)) > eps))
      return undefined;
    const faces: FaceName[] = [];
    for (const [k, axis] of AXES.entries()) {
      if (k === along) continue;
      const v = a.getComponent(k);
      if (Math.abs(v) <= eps) faces.push(faceOf(axis, -1));
      else if (Math.abs(v - (size[k] ?? 0)) <= eps) faces.push(faceOf(axis, 1));
      else return undefined;
    }
    const [f1, f2] = faces;
    return f1 && f2 ? edgeName(f1, f2) : undefined;
  }
}

/** Distance from (x, y) to the screen segment a–b. */
export function segmentDistance(
  x: number,
  y: number,
  a: { x: number; y: number },
  b: { x: number; y: number },
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len2)) : 0;
  return Math.hypot(x - (a.x + t * dx), y - (a.y + t * dy));
}

/**
 * The geometry's own triangle for a hit. The BVH builds (and reorders) an index for our unshared
 * triangles, so the hit's face index counts index triples; each vertex still belongs to exactly
 * one source triangle.
 */
export function sourceTriangle(mesh: Mesh, faceIndex: number): number {
  const index = mesh.geometry.index;
  return index ? Math.floor(index.getX(faceIndex * 3) / 3) : faceIndex;
}
