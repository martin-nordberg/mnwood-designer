/**
 * Geometry kernel interface [ARCH-10]. Everything outside src/geometry/kernel/ talks to solids
 * through this interface only, so the engine behind it can be swapped. See docs/design.md §7.2.
 */

export type Vec2 = readonly [number, number];
export type Vec3 = readonly [number, number, number];
/** Column-major 4x4 affine matrix (16 numbers), the same layout as Three.js `Matrix4.elements`. */
export type Mat4 = readonly number[];
/** One closed, counter-clockwise outline. */
export type Polygon2D = readonly Vec2[];

/** Opaque handle to a solid owned by the kernel. Free it with `dispose`. */
export interface Solid {
  readonly __solid: unique symbol;
}

/** Where a triangle came from: a blank face, a joint cutter, a shaping cutter… */
export type Tag = number;

export interface MeshData {
  /** xyz per vertex. */
  positions: Float32Array;
  /** Three vertex indices per triangle. */
  indices: Uint32Array;
  /** One tag per triangle; 0 when the source was never tagged. */
  tags: Uint16Array;
}

export interface Bounds {
  min: [number, number, number];
  max: [number, number, number];
}

export interface Kernel {
  /** Axis-aligned box with one corner at the origin. */
  box(size: Vec3): Solid;
  /** Cylinder along +Z from the origin. */
  cylinder(radius: number, height: number, segments: number): Solid;
  /** A solid from a closed, indexed triangle mesh (e.g. one this kernel produced). */
  fromMesh(mesh: Pick<MeshData, "positions" | "indices">): Solid;
  /** Extrude polygons in the XY plane along +Z. */
  extrude(polygons: readonly Polygon2D[], height: number): Solid;
  /** Revolve a profile in (x = radius, y = height) about the y axis, which becomes +Z. */
  revolve(profile: Polygon2D, segments: number): Solid;

  union(solids: readonly Solid[]): Solid;
  subtract(from: Solid, cutters: readonly Solid[]): Solid;
  intersect(a: Solid, b: Solid): Solid;
  /** Keep the part of `s` on the side the normal points to, `offset` along it from the origin. */
  trimByPlane(s: Solid, normal: Vec3, offset: number): Solid;
  transform(s: Solid, m: Mat4): Solid;
  translate(s: Solid, v: Vec3): Solid;

  /** Mark every triangle of `s` (call on primitives, before booleans). */
  tag(s: Solid, tag: Tag): Solid;

  /**
   * The cross-section of `s` with the plane z = 0: its outlines (counter-clockwise outside,
   * clockwise holes) and a triangulation, three indices per triangle into the outlines' points
   * taken in order.
   */
  slice(s: Solid): { polygons: Polygon2D[]; triangles: Uint32Array };

  volume(s: Solid): number;
  bounds(s: Solid): Bounds;
  /** True when the solid is a valid, closed manifold. */
  isValid(s: Solid): boolean;
  isEmpty(s: Solid): boolean;
  toMesh(s: Solid): MeshData;

  dispose(...solids: Solid[]): void;
}
