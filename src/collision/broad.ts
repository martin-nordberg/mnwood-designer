/**
 * Broad phase (design §9.1) [COLL-09]: sweep and prune over world bounding boxes along X. With the
 * part counts of furniture (500 or fewer) one sorted sweep is as fast as a tree and much simpler.
 */

export interface Aabb {
  id: string;
  min: readonly [number, number, number];
  max: readonly [number, number, number];
}

/** Pairs whose boxes overlap by more than `eps` on every axis (touching doesn't count). */
export function overlappingPairs(boxes: readonly Aabb[], eps = 0): [string, string][] {
  const sorted = [...boxes].sort((a, b) => a.min[0] - b.min[0]);
  const pairs: [string, string][] = [];
  const active: Aabb[] = [];
  for (const b of sorted) {
    // Drop boxes that end before this one starts.
    for (let i = active.length - 1; i >= 0; i--)
      if ((active[i] as Aabb).max[0] <= b.min[0] + eps) active.splice(i, 1);
    for (const a of active) {
      if (
        a.max[1] > b.min[1] + eps &&
        b.max[1] > a.min[1] + eps &&
        a.max[2] > b.min[2] + eps &&
        b.max[2] > a.min[2] + eps
      )
        pairs.push(a.id < b.id ? [a.id, b.id] : [b.id, a.id]);
    }
    active.push(b);
  }
  return pairs;
}
