/**
 * The curve editor for part shapes: a turning's profile [PART-04] (more to come for profile
 * parts and bent laminations). The shape's curve is stored as fractions of the part's size; the
 * editor shows it full size.
 */

import type { Session } from "../../app/session.ts";
import { setLamination, setOutline, setTurning } from "../../commands/partCommands.ts";
import { flattenCurve, mapCurve } from "../../geometry/curves/curves.ts";
import { bandPolygon, lamToPlan } from "../../geometry/parts/bentLam.ts";
import { MIN_TURNED } from "../../geometry/parts/turned.ts";
import { formatForSettings } from "../../model/format.ts";
import { parameterValues } from "../../model/parameters.ts";
import { parseLength } from "../../model/parse.ts";
import type { InstId, Vec2 } from "../../model/types.ts";
import { editCurve } from "./curveEditor.tsx";

/** The turning's profile, drawn as its radius above the axis. */
export async function editTurning(session: Session, inst: InstId): Promise<boolean> {
  const { store } = session;
  const m = store.current();
  const def = m.definitions[m.instances[inst]?.defId ?? ""];
  if (def?.kind !== "turned") return false;
  const { length: L, diameter: d } = def.shape;
  const R = d / 2;
  const toView = (p: Vec2): Vec2 => [p[0] * L, p[1] * R];
  const fromView = (p: Vec2): Vec2 => [p[0] / L, p[1] / R];
  const fmt = (v: number) => formatForSettings(v, m.settings);
  const r = await editCurve(session, {
    title: "Edit turning profile",
    message:
      "The turning's outline above its center line, end to end, drawn taller than it is; square sections stay full size. Drag the points (Alt: no snapping), or select one and type where it goes.",
    width: L,
    height: R,
    yUp: true,
    exaggerate: true,
    curve: mapCurve(def.shape.profile, toView),
    guide: [
      [0, 0],
      [L, 0],
    ],
    // The waste: what's turned away above the profile.
    fill: (c, chord) => [[[0, R], ...flattenCurve(c, chord), [L, R]]],
    labels: ["From the L- end", "Diameter"],
    clamp: ([x, y], end) => {
      const xx = end ? (x < L / 2 ? 0 : L) : Math.min(Math.max(x, 0), L);
      return [xx, Math.min(Math.max(y, MIN_TURNED * R), R)];
    },
    preview: (c) =>
      store.preview(setTurning, { def: def.id, changes: { profile: mapCurve(c, fromView) } }),
    // The second coordinate is shown and typed as a diameter.
    format: (v, axis) => fmt(axis === 1 ? v * 2 : v),
    parse: (text, axis) => {
      const p = parseLength(text, m.settings.units, parameterValues(store.current()));
      if (!p.ok) return { ok: false, message: p.message };
      return { ok: true, value: axis === 1 ? p.value / 2 : p.value };
    },
    units: m.settings.units,
  });
  return r !== undefined;
}

/** A shaped part's outline over its L × W blank [PART-05]. */
export async function editOutline(session: Session, inst: InstId): Promise<boolean> {
  const { store } = session;
  const m = store.current();
  const def = m.definitions[m.instances[inst]?.defId ?? ""];
  if (def?.kind !== "profile") return false;
  const { length: L, width: W } = def.shape;
  const toView = (p: Vec2): Vec2 => [p[0] * L, p[1] * W];
  const fromView = (p: Vec2): Vec2 => [p[0] / L, p[1] / W];
  const fmt = (v: number) => formatForSettings(v, m.settings);
  const r = await editCurve(session, {
    title: "Edit outline",
    message:
      "The part's shape over its blank (dashed), cut through the thickness. Drag the points (Alt: no snapping), or select one and type where it goes; the outline closes on its first point.",
    width: L,
    height: W,
    yUp: true,
    closed: true,
    keepInside: true,
    curve: mapCurve(def.shape.outline, toView),
    fill: (c, chord) => [flattenCurve(c, chord)],
    labels: ["Along the length (from L-)", "Across the width (from W-)"],
    clamp: ([x, y]) => [Math.min(Math.max(x, 0), L), Math.min(Math.max(y, 0), W)],
    preview: (c) => store.preview(setOutline, { def: def.id, outline: mapCurve(c, fromView) }),
    format: (v) => fmt(v),
    parse: (text) => {
      const p = parseLength(text, m.settings.units, parameterValues(store.current()));
      return p.ok ? { ok: true, value: p.value } : { ok: false, message: p.message };
    },
    units: m.settings.units,
  });
  return r !== undefined;
}

/** A bent lamination's path in its plan, with the band it makes [PART-06]. */
export async function editLamination(session: Session, inst: InstId): Promise<boolean> {
  const { store } = session;
  const m = store.current();
  const def = m.definitions[m.instances[inst]?.defId ?? ""];
  if (def?.kind !== "bentLam") return false;
  const { length: L, width: W, stack } = def.shape;
  const map = lamToPlan(def.shape);
  const h = stack / 2;
  const fmt = (v: number) => formatForSettings(v, m.settings);
  const r = await editCurve(session, {
    title: "Edit lamination path",
    message:
      "The plies' centerline seen from above, with the glued-up band it makes. Drag the points (Alt: no snapping), or select one and type where it goes.",
    width: L,
    height: W,
    yUp: true,
    keepInside: true,
    curve: mapCurve(def.shape.path, map.to),
    fill: (c, chord) => [bandPolygon(flattenCurve(c, chord), stack)],
    labels: ["Along the length (from L-)", "Across the width (from W-)"],
    clamp: ([x, y]) => [Math.min(Math.max(x, h), L - h), Math.min(Math.max(y, h), W - h)],
    preview: (c) =>
      store.preview(setLamination, { def: def.id, changes: { path: mapCurve(c, map.from) } }),
    format: (v) => fmt(v),
    parse: (text) => {
      const p = parseLength(text, m.settings.units, parameterValues(store.current()));
      return p.ok ? { ok: true, value: p.value } : { ok: false, message: p.message };
    },
    units: m.settings.units,
  });
  return r !== undefined;
}
