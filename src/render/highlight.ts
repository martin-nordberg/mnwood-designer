/**
 * Highlight overlays for faces and edges [SEL-12]: a translucent copy of a face's triangles, or a
 * bright line along an edge, drawn over the parts.
 */

import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  type Vector3,
} from "three";
import type { GeometryClient } from "../geometry/client.ts";
import { AXIS_INDEX, bodySize, faceAxis, faceSign } from "../model/transforms.ts";
import type { FaceName, InstId, Model } from "../model/types.ts";
import type { SceneSync } from "./sceneSync.ts";

export const ACCENT = new Color("#6fa8dc");
export const HOVER = new Color("#a9cdf0");

export type FaceTarget = { instId: InstId; face: FaceName; hover?: boolean };
export type EdgeTarget = { a: Vector3; b: Vector3; hover?: boolean };

export class Highlights {
  readonly group = new Group();
  private readonly faceMaterial = new MeshBasicMaterial({
    color: ACCENT,
    transparent: true,
    opacity: 0.45,
    side: DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  private readonly faceHoverMaterial = this.faceMaterial.clone();
  private readonly edgeMaterial = new LineBasicMaterial({
    color: ACCENT,
    depthTest: false,
    transparent: true,
  });
  private readonly edgeHoverMaterial = new LineBasicMaterial({
    color: HOVER,
    depthTest: false,
    transparent: true,
  });

  constructor(
    private readonly scene: SceneSync,
    private readonly client: GeometryClient | undefined,
    private readonly model: () => Model,
  ) {
    this.faceHoverMaterial.color = HOVER;
    this.faceHoverMaterial.opacity = 0.3;
    this.group.renderOrder = 10;
  }

  set(faces: readonly FaceTarget[], edges: readonly EdgeTarget[]): void {
    this.clear();
    for (const f of faces) {
      const obj = this.scene.objects.get(f.instId);
      if (!obj?.mesh.visible) continue;
      const positions = this.faceTriangles(f.instId, f.face);
      if (!positions?.length) continue;
      const g = new BufferGeometry();
      g.setAttribute("position", new BufferAttribute(positions, 3));
      const mesh = new Mesh(g, f.hover ? this.faceHoverMaterial : this.faceMaterial);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(obj.mesh.matrixWorld);
      // The stand-in box is scaled; its face quad is already in body units.
      if (obj.geometryKey.startsWith("blank:")) {
        const def = this.def(f.instId);
        if (def) {
          const [l, w, t] = bodySize(def);
          mesh.matrix.scale({ x: 1 / l, y: 1 / w, z: 1 / t } as Vector3);
        }
      }
      mesh.renderOrder = 10;
      this.group.add(mesh);
    }
    for (const e of edges) {
      const g = new BufferGeometry();
      g.setAttribute(
        "position",
        new BufferAttribute(new Float32Array([...e.a.toArray(), ...e.b.toArray()]), 3),
      );
      const line = new LineSegments(g, e.hover ? this.edgeHoverMaterial : this.edgeMaterial);
      line.renderOrder = 11;
      this.group.add(line);
    }
  }

  clear(): void {
    for (const child of [...this.group.children]) {
      (child as Mesh).geometry.dispose();
      this.group.remove(child);
    }
  }

  dispose(): void {
    this.clear();
    this.faceMaterial.dispose();
    this.faceHoverMaterial.dispose();
    this.edgeMaterial.dispose();
    this.edgeHoverMaterial.dispose();
  }

  private def(instId: InstId) {
    const m = this.model();
    const inst = m.instances[instId];
    return inst ? m.definitions[inst.defId] : undefined;
  }

  /** Local triangles of a blank face: the tagged triangles, or a quad on the stand-in box. */
  private faceTriangles(instId: InstId, face: FaceName): Float32Array | undefined {
    const obj = this.scene.objects.get(instId);
    const part = this.client?.partOf(instId);
    if (obj?.tags && part && !obj.geometryKey.startsWith("blank:")) {
      const pos = obj.mesh.geometry.getAttribute("position");
      const out: number[] = [];
      for (let t = 0; t < obj.tags.length; t++) {
        const info = part.tagTable[obj.tags[t] ?? 0];
        if (info?.kind !== "face" || info.face !== face) continue;
        for (let c = 0; c < 3; c++)
          out.push(pos.getX(t * 3 + c), pos.getY(t * 3 + c), pos.getZ(t * 3 + c));
      }
      return new Float32Array(out);
    }
    const def = this.def(instId);
    if (!def) return undefined;
    const size = bodySize(def);
    const k = AXIS_INDEX[faceAxis(face)];
    const v = faceSign(face) > 0 ? (size[k] ?? 0) : 0;
    const [i, j] = [0, 1, 2].filter((n) => n !== k) as [number, number];
    const corner = (a: number, b: number) => {
      const p = [0, 0, 0];
      p[k] = v;
      p[i] = a ? (size[i] ?? 0) : 0;
      p[j] = b ? (size[j] ?? 0) : 0;
      return p;
    };
    return new Float32Array([
      ...corner(0, 0),
      ...corner(1, 0),
      ...corner(1, 1),
      ...corner(0, 0),
      ...corner(1, 1),
      ...corner(0, 1),
    ]);
  }
}
