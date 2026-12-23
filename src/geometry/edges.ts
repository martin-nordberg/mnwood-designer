/** Feature edges of an indexed mesh: edges whose dihedral angle exceeds a threshold (§7.3 step 6). */

export function featureEdges(
  positions: Float32Array,
  indices: Uint32Array,
  thresholdDeg = 20,
): Float32Array {
  const triCount = indices.length / 3;
  const normals = new Float32Array(triCount * 3);
  for (let t = 0; t < triCount; t++) {
    const a = (indices[t * 3] as number) * 3;
    const b = (indices[t * 3 + 1] as number) * 3;
    const c = (indices[t * 3 + 2] as number) * 3;
    const ux = (positions[b] as number) - (positions[a] as number);
    const uy = (positions[b + 1] as number) - (positions[a + 1] as number);
    const uz = (positions[b + 2] as number) - (positions[a + 2] as number);
    const vx = (positions[c] as number) - (positions[a] as number);
    const vy = (positions[c + 1] as number) - (positions[a + 1] as number);
    const vz = (positions[c + 2] as number) - (positions[a + 2] as number);
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    normals[t * 3] = nx;
    normals[t * 3 + 1] = ny;
    normals[t * 3 + 2] = nz;
  }
  const cosThreshold = Math.cos((thresholdDeg * Math.PI) / 180);
  // Map each undirected edge to the first triangle that used it.
  const firstTri = new Map<number, number>();
  const vertCount = positions.length / 3;
  const out: number[] = [];
  for (let t = 0; t < triCount; t++) {
    for (let e = 0; e < 3; e++) {
      const i = indices[t * 3 + e] as number;
      const j = indices[t * 3 + ((e + 1) % 3)] as number;
      const key = i < j ? i * vertCount + j : j * vertCount + i;
      const other = firstTri.get(key);
      if (other === undefined) {
        firstTri.set(key, t);
        continue;
      }
      firstTri.delete(key);
      const dot =
        (normals[t * 3] as number) * (normals[other * 3] as number) +
        (normals[t * 3 + 1] as number) * (normals[other * 3 + 1] as number) +
        (normals[t * 3 + 2] as number) * (normals[other * 3 + 2] as number);
      if (dot < cosThreshold) {
        out.push(
          positions[i * 3] as number,
          positions[i * 3 + 1] as number,
          positions[i * 3 + 2] as number,
          positions[j * 3] as number,
          positions[j * 3 + 1] as number,
          positions[j * 3 + 2] as number,
        );
      }
    }
  }
  // Edges seen once are open boundaries (shouldn't happen for manifold solids); draw them too.
  for (const [key] of firstTri) {
    const i = Math.floor(key / vertCount);
    const j = key % vertCount;
    out.push(
      positions[i * 3] as number,
      positions[i * 3 + 1] as number,
      positions[i * 3 + 2] as number,
      positions[j * 3] as number,
      positions[j * 3 + 1] as number,
      positions[j * 3 + 2] as number,
    );
  }
  return new Float32Array(out);
}
