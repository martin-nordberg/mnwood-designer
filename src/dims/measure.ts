/** Measurements for the Measure tool [DIM-14]. */

import type { Vector3 } from "three";

export interface Measurement {
  a: Vector3;
  b: Vector3;
}

/** The distance and its components, each formatted in the model's units. */
export function describeMeasurement(
  m: Measurement,
  fmt: (v: number) => string,
): { distance: string; parts: string } {
  const d = m.b.clone().sub(m.a);
  const r = (v: number) => (Math.abs(v) < 1e-9 ? 0 : v);
  return {
    distance: fmt(d.length()),
    parts: `ΔX ${fmt(Math.abs(r(d.x)))}, ΔY ${fmt(Math.abs(r(d.y)))}, ΔZ ${fmt(Math.abs(r(d.z)))}`,
  };
}
