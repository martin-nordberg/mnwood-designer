/**
 * Curve tooling (design §7.3, §7.6) [PART-05, SHAPE-07]: open 2-D curves made of segments —
 * straight lines, **3-point arcs** (start, a point on the arc, end) and **fair curves** (a
 * natural cubic spline through chosen points: what a thin drafting batten bent through pins
 * does, near enough). Each is faceted to the model's chord error (design §441), the same way
 * everywhere, so linked copies stay identical.
 */

import type { Curve2D, CurveSeg, Vec2 } from "../../model/types.ts";

type P = readonly [number, number];

/** The circle through three points, or undefined when they're in a line. */
export function circleThrough(a: P, b: P, c: P): { center: Vec2; radius: number } | undefined {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  const scale = Math.max(1, Math.hypot(a[0] - c[0], a[1] - c[1]) ** 2);
  if (Math.abs(d) < 1e-9 * scale) return undefined;
  const a2 = a[0] ** 2 + a[1] ** 2;
  const b2 = b[0] ** 2 + b[1] ** 2;
  const c2 = c[0] ** 2 + c[1] ** 2;
  const x = (a2 * (b[1] - c[1]) + b2 * (c[1] - a[1]) + c2 * (a[1] - b[1])) / d;
  const y = (a2 * (c[0] - b[0]) + b2 * (a[0] - c[0]) + c2 * (b[0] - a[0])) / d;
  return { center: [x, y], radius: Math.hypot(a[0] - x, a[1] - y) };
}

/** Segments for a full circle of radius r at this chord error: 8 to 96 [SHAPE-10]. */
export function circleSegments(r: number, chordError: number): number {
  if (!(r > chordError)) return 8;
  const n = Math.ceil(Math.PI / Math.acos(1 - chordError / r));
  return Math.min(96, Math.max(8, n));
}

/** An arc from `a` through `via` to `b`, as points after `a` (ending at `b`). */
export function arcPoints(a: P, via: P, b: P, chordError: number): Vec2[] {
  const c = circleThrough(a, via, b);
  if (!c) return [[b[0], b[1]]];
  const ang = (p: P) => Math.atan2(p[1] - c.center[1], p[0] - c.center[0]);
  const t0 = ang(a);
  const turn = (x: number) => ((x % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  const toEnd = turn(ang(b) - t0);
  const toVia = turn(ang(via) - t0);
  const sweep = toVia < toEnd ? toEnd : toEnd - 2 * Math.PI;
  // Within the chord error however big the radius (a long, shallow arch), up to 128 segments.
  const step = c.radius > chordError ? 2 * Math.acos(1 - chordError / c.radius) : Math.PI / 4;
  const n = Math.min(128, Math.max(2, Math.ceil(Math.abs(sweep) / step)));
  const out: Vec2[] = [];
  for (let i = 1; i < n; i++) {
    const t = t0 + (sweep * i) / n;
    out.push([c.center[0] + c.radius * Math.cos(t), c.center[1] + c.radius * Math.sin(t)]);
  }
  out.push([b[0], b[1]]);
  return out;
}

/** Second derivatives of a natural cubic spline through (t, y). */
function splineM(t: number[], y: number[]): number[] {
  const n = t.length;
  const m = new Array<number>(n).fill(0);
  if (n < 3) return m;
  // Tridiagonal system for M1..M(n-2) (M0 = M(n-1) = 0), solved by the Thomas algorithm.
  const a: number[] = [];
  const b: number[] = [];
  const c: number[] = [];
  const d: number[] = [];
  for (let i = 1; i < n - 1; i++) {
    const h0 = (t[i] ?? 0) - (t[i - 1] ?? 0);
    const h1 = (t[i + 1] ?? 0) - (t[i] ?? 0);
    a.push(h0);
    b.push(2 * (h0 + h1));
    c.push(h1);
    d.push(6 * (((y[i + 1] ?? 0) - (y[i] ?? 0)) / h1 - ((y[i] ?? 0) - (y[i - 1] ?? 0)) / h0));
  }
  const k = b.length;
  for (let i = 1; i < k; i++) {
    const w = (a[i] ?? 0) / (b[i - 1] ?? 1);
    b[i] = (b[i] ?? 0) - w * (c[i - 1] ?? 0);
    d[i] = (d[i] ?? 0) - w * (d[i - 1] ?? 0);
  }
  for (let i = k - 1; i >= 0; i--)
    m[i + 1] = ((d[i] ?? 0) - (c[i] ?? 0) * (m[i + 2] ?? 0)) / (b[i] ?? 1);
  return m;
}

/**
 * A fair curve through `pts` (at least two), parameterized by chord length: s from 0 to 1, the
 * points at `knots`.
 */
export function fairCurve(pts: readonly P[]): ((s: number) => Vec2) & { knots: number[] } {
  const t = [0];
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i] as P;
    const q = pts[i - 1] as P;
    t.push((t[i - 1] ?? 0) + Math.max(1e-9, Math.hypot(p[0] - q[0], p[1] - q[1])));
  }
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const mx = splineM(t, xs);
  const my = splineM(t, ys);
  const total = t[t.length - 1] ?? 0;
  const f = (s: number): Vec2 => {
    const u = Math.min(Math.max(s, 0), 1) * total;
    let i = 0;
    while (i < t.length - 2 && u > (t[i + 1] ?? 0)) i++;
    const t0 = t[i] ?? 0;
    const t1 = t[i + 1] ?? 0;
    const h = t1 - t0;
    const A = (t1 - u) / h;
    const B = (u - t0) / h;
    const at = (y: number[], m: number[]) =>
      A * (y[i] ?? 0) +
      B * (y[i + 1] ?? 0) +
      (((A ** 3 - A) * (m[i] ?? 0) + (B ** 3 - B) * (m[i + 1] ?? 0)) * h * h) / 6;
    return [at(xs, mx), at(ys, my)];
  };
  return Object.assign(f, { knots: t.map((x) => x / total) });
}

/** A fair curve's points after the first, subdivided until each chord is within `chordError`. */
export function fairPoints(pts: readonly P[], chordError: number): Vec2[] {
  if (pts.length < 3) {
    const last = pts[pts.length - 1] as P;
    return [[last[0], last[1]]];
  }
  const f = fairCurve(pts);
  const out: Vec2[] = [];
  const spans = pts.length - 1;
  const step = (s0: number, s1: number, p0: Vec2, p1: Vec2, depth: number) => {
    const sm = (s0 + s1) / 2;
    const pm = f(sm);
    const dev = Math.hypot(pm[0] - (p0[0] + p1[0]) / 2, pm[1] - (p0[1] + p1[1]) / 2);
    if (depth < 10 && (dev > chordError || depth < 2)) {
      step(s0, sm, p0, pm, depth + 1);
      step(sm, s1, pm, p1, depth + 1);
    } else out.push(p1);
  };
  for (let i = 0; i < spans; i++) {
    const s0 = f.knots[i] ?? 0;
    const s1 = f.knots[i + 1] ?? 1;
    step(s0, s1, f(s0), f(s1), 0);
  }
  const last = pts[pts.length - 1] as P;
  out[out.length - 1] = [last[0], last[1]];
  return out;
}

/** The points a segment adds after `from`. */
export function segPoints(from: P, seg: CurveSeg, chordError: number): Vec2[] {
  switch (seg.kind) {
    case "line":
      return [[seg.to[0], seg.to[1]]];
    case "arc":
      return arcPoints(from, seg.via, seg.to, chordError);
    case "fair":
      return fairPoints([from, ...seg.via, seg.to], chordError);
  }
}

/** The whole curve as a polyline, starting at `start`. */
export function flattenCurve(curve: Curve2D, chordError: number): Vec2[] {
  const out: Vec2[] = [[curve.start[0], curve.start[1]]];
  let at: P = curve.start;
  for (const seg of curve.segs) {
    out.push(...segPoints(at, seg, chordError));
    at = seg.to;
  }
  return out;
}

/** Every point that defines the curve (its handles), in order: start, then each segment's. */
export function curveHandles(curve: Curve2D): Vec2[] {
  const out: Vec2[] = [curve.start];
  for (const s of curve.segs) {
    if (s.kind === "arc") out.push(s.via);
    if (s.kind === "fair") out.push(...s.via);
    out.push(s.to);
  }
  return out;
}

/** The same curve with handle `i` moved to `p` (handles numbered as `curveHandles`). */
export function moveHandle(curve: Curve2D, i: number, p: Vec2): Curve2D {
  const c: Curve2D = structuredClone(curve) as Curve2D;
  if (i === 0) return { ...c, start: p };
  let k = 1;
  for (const s of c.segs) {
    const via = s.kind === "arc" ? [s.via] : s.kind === "fair" ? s.via : [];
    for (let j = 0; j < via.length; j++, k++)
      if (k === i) {
        if (s.kind === "arc") s.via = p;
        else if (s.kind === "fair") s.via[j] = p;
        return c;
      }
    if (k === i) {
      s.to = p;
      return c;
    }
    k++;
  }
  return c;
}

/** The deepest point of the curve below the line y = 0 (into the part) and its bounds. */
export function curveBounds(curve: Curve2D, chordError: number): { min: Vec2; max: Vec2 } {
  const pts = flattenCurve(curve, chordError);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { min: [Math.min(...xs), Math.min(...ys)], max: [Math.max(...xs), Math.max(...ys)] };
}

/** Change a segment between a 3-point arc and a fair curve, keeping its points. */
export function convertSeg(seg: CurveSeg, from: P, kind: CurveSeg["kind"]): CurveSeg {
  const via: Vec2[] = seg.kind === "arc" ? [seg.via] : seg.kind === "fair" ? seg.via : [];
  const mid: Vec2 = via[0] ?? [(from[0] + seg.to[0]) / 2, (from[1] + seg.to[1]) / 2];
  if (kind === "line") return { kind, to: seg.to };
  if (kind === "arc") return { kind, via: via[Math.floor(via.length / 2)] ?? mid, to: seg.to };
  return { kind, via: via.length ? via : [mid], to: seg.to };
}

/** The curve with every point (ends and through-points) mapped by `f`. */
export function mapCurve(curve: Curve2D, f: (p: Vec2) => Vec2): Curve2D {
  return {
    start: f(curve.start),
    segs: curve.segs.map((s) =>
      s.kind === "line"
        ? { kind: "line", to: f(s.to) }
        : s.kind === "arc"
          ? { kind: "arc", via: f(s.via), to: f(s.to) }
          : { kind: "fair", via: s.via.map(f), to: f(s.to) },
    ),
  };
}
