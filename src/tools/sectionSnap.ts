/**
 * Snapping in a view with a section plane [VIEW-09] (design §10.8): points on the cut-away side
 * are dropped, edges that cross the plane end on it, and the cut faces' outlines can be snapped
 * to (to measure a wall's thickness on the cut, say).
 */

import { Vector3 } from "three";
import type { InstId, SectionPlane } from "../model/types.ts";
import type { Viewport } from "../render/renderer.ts";
import { isCutAway, sideOf } from "../render/section.ts";
import type { Candidates, SnapEdge, SnapPoint } from "../snapping/snap.ts";
import type { ToolContext } from "./tool.ts";

export function sectionCandidates(
  c: Candidates,
  s: SectionPlane | undefined,
  outlines: ReadonlyMap<InstId, Float32Array>,
): Candidates {
  if (!s?.on) return c;
  // Points that aren't on a part (the UCS origin) aren't cut.
  const points: SnapPoint[] = c.points.filter(
    (p) => p.inst === undefined || !isCutAway(s, p.inst, p.point),
  );
  const edges: SnapEdge[] = [];
  for (const e of c.edges) {
    const ca = isCutAway(s, e.inst, e.a);
    const cb = isCutAway(s, e.inst, e.b);
    if (ca && cb) continue;
    if (!ca && !cb) edges.push(e);
    else {
      // Cut short where it crosses the plane.
      const da = sideOf(s, e.a);
      const db = sideOf(s, e.b);
      const at = e.a.clone().lerp(e.b, da / (da - db));
      edges.push(ca ? { ...e, a: at } : { ...e, b: at });
    }
  }
  for (const [inst, seg] of outlines)
    for (let i = 0; i + 5 < seg.length; i += 6) {
      const a = new Vector3(seg[i], seg[i + 1], seg[i + 2]);
      const b = new Vector3(seg[i + 3], seg[i + 4], seg[i + 5]);
      points.push({ kind: "vertex", point: a, inst });
      edges.push({ a, b, inst });
    }
  return { points, edges };
}

/** A tool's snap candidates as a viewport shows them. */
export function forView(ctx: ToolContext, vp: Viewport, c: Candidates): Candidates {
  const s = vp.section;
  if (!s?.on) return c;
  return sectionCandidates(c, s, ctx.caps?.outlines(vp.id) ?? new Map());
}
