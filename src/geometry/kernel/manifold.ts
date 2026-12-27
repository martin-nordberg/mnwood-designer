/**
 * Kernel implementation backed by manifold-3d (WASM) [ARCH-10]. See docs/design.md §7.2.
 *
 * Tagging: `tag()` re-marks a primitive as a manifold "original" with its own ID and remembers
 * which tag that ID stands for. Booleans keep track of the original each triangle came from, so
 * `toMesh()` can report a tag per triangle.
 */

import Module, { type Manifold, type ManifoldToplevel } from "manifold-3d";
import type { Bounds, Kernel, Mat4, MeshData, Polygon2D, Solid, Tag, Vec3 } from "./interface.ts";

type ManifoldStatic = ManifoldToplevel["Manifold"];

const asManifold = (s: Solid) => s as unknown as Manifold;
const asSolid = (m: Manifold) => m as unknown as Solid;

export interface ManifoldKernelOptions {
  /** URL of manifold.wasm in the browser (from Vite's `?url` import). Bun finds it on its own. */
  wasmUrl?: string;
}

/** Load the WASM module and return a kernel. */
export async function createManifoldKernel(options: ManifoldKernelOptions = {}): Promise<Kernel> {
  const { wasmUrl } = options;
  const wasm = await Module(wasmUrl ? { locateFile: () => wasmUrl } : undefined);
  wasm.setup();
  return new ManifoldKernel(wasm.Manifold, wasm);
}

class ManifoldKernel implements Kernel {
  private readonly tagByOriginalId = new Map<number, Tag>();

  constructor(
    private readonly M: ManifoldStatic,
    private readonly wasm: ManifoldToplevel,
  ) {}

  box(size: Vec3): Solid {
    return asSolid(this.M.cube([size[0], size[1], size[2]], false));
  }

  cylinder(radius: number, height: number, segments: number): Solid {
    return asSolid(this.M.cylinder(height, radius, radius, segments, false));
  }

  fromMesh(mesh: Pick<MeshData, "positions" | "indices">): Solid {
    const m = new this.wasm.Mesh({
      numProp: 3,
      vertProperties: new Float32Array(mesh.positions),
      triVerts: new Uint32Array(mesh.indices),
    });
    // Float32 round trips can split shared vertices; merge them back before building.
    m.merge();
    return asSolid(new this.M(m));
  }

  revolve(profile: Polygon2D, segments: number): Solid {
    const cs = new this.wasm.CrossSection([profile.map(([x, y]) => [x, y])]);
    try {
      return asSolid(this.M.revolve(cs, segments));
    } finally {
      cs.delete();
    }
  }

  extrude(polygons: readonly Polygon2D[], height: number): Solid {
    const cs = new this.wasm.CrossSection(polygons.map((p) => p.map(([x, y]) => [x, y])));
    try {
      return asSolid(this.M.extrude(cs, height));
    } finally {
      cs.delete();
    }
  }

  union(solids: readonly Solid[]): Solid {
    return asSolid(this.M.union(solids.map(asManifold)));
  }

  subtract(from: Solid, cutters: readonly Solid[]): Solid {
    if (cutters.length === 0) return asSolid(asManifold(from).translate([0, 0, 0]));
    // One union of the cutters, then a single difference (batched cuts, design §7.3 step 5).
    const tool =
      cutters.length === 1
        ? asManifold(cutters[0] as Solid)
        : this.M.union(cutters.map(asManifold));
    try {
      return asSolid(asManifold(from).subtract(tool));
    } finally {
      if (cutters.length > 1) tool.delete();
    }
  }

  intersect(a: Solid, b: Solid): Solid {
    return asSolid(asManifold(a).intersect(asManifold(b)));
  }

  trimByPlane(s: Solid, normal: Vec3, offset: number): Solid {
    return asSolid(asManifold(s).trimByPlane([normal[0], normal[1], normal[2]], offset));
  }

  transform(s: Solid, m: Mat4): Solid {
    if (m.length !== 16) throw new Error("transform: expected 16 numbers");
    return asSolid(asManifold(s).transform(m as unknown as Parameters<Manifold["transform"]>[0]));
  }

  translate(s: Solid, v: Vec3): Solid {
    return asSolid(asManifold(s).translate([v[0], v[1], v[2]]));
  }

  tag(s: Solid, tag: Tag): Solid {
    const original = asManifold(s).asOriginal();
    this.tagByOriginalId.set(original.originalID(), tag);
    return asSolid(original);
  }

  slice(s: Solid): { polygons: Polygon2D[]; triangles: Uint32Array } {
    const cs = asManifold(s).slice(0);
    try {
      const polygons = cs.toPolygons().map((p) => p.map(([x, y]) => [x, y] as const));
      if (!polygons.length) return { polygons, triangles: new Uint32Array() };
      const tris = this.wasm.triangulate(
        polygons.map((p) => p.map(([x, y]) => [x, y])),
        -1,
      );
      return { polygons, triangles: new Uint32Array(tris.flat()) };
    } finally {
      cs.delete();
    }
  }

  volume(s: Solid): number {
    return asManifold(s).volume();
  }

  bounds(s: Solid): Bounds {
    const { min, max } = asManifold(s).boundingBox();
    return { min: [min[0], min[1], min[2]], max: [max[0], max[1], max[2]] };
  }

  isValid(s: Solid): boolean {
    return asManifold(s).status() === "NoError";
  }

  isEmpty(s: Solid): boolean {
    return asManifold(s).isEmpty();
  }

  toMesh(s: Solid): MeshData {
    const mesh = asManifold(s).getMesh();
    const { numProp, vertProperties, triVerts, runIndex, runOriginalID } = mesh;
    const vertCount = vertProperties.length / numProp;
    const positions = new Float32Array(vertCount * 3);
    for (let v = 0; v < vertCount; v++) {
      positions[v * 3] = vertProperties[v * numProp] as number;
      positions[v * 3 + 1] = vertProperties[v * numProp + 1] as number;
      positions[v * 3 + 2] = vertProperties[v * numProp + 2] as number;
    }
    const tags = new Uint16Array(triVerts.length / 3);
    for (let run = 0; run < runOriginalID.length; run++) {
      const tag = this.tagByOriginalId.get(runOriginalID[run] as number) ?? 0;
      const start = (runIndex[run] as number) / 3;
      const end = (runIndex[run + 1] as number) / 3;
      tags.fill(tag, start, end);
    }
    return { positions, indices: new Uint32Array(triVerts), tags };
  }

  dispose(...solids: Solid[]): void {
    for (const s of solids) {
      const m = asManifold(s);
      // A tagged primitive's ID can be forgotten once it's freed: meshes are read before that.
      const id = m.originalID();
      if (id >= 0) this.tagByOriginalId.delete(id);
      m.delete();
    }
  }
}
