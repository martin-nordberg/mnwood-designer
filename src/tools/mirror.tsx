/**
 * The Mirror tool [DUP-02, DUP-03]: with parts selected, pick the mirror plane —
 *
 * - click a part's face: mirror across that face's plane;
 * - Shift-click two parallel faces: mirror across the plane midway between them;
 * - press X, Y or Z, then click a point (snapping to corners and midpoints): mirror across the
 *   world plane through it.
 *
 * The mirror images are linked to their sources (one group; four legs by mirroring twice) and
 * selected.
 */

import { createSignal } from "solid-js";
import { Vector3 } from "three";
import { offerJointCopies } from "../app/jointCopy.ts";
import { mirrorParts } from "../commands/linkCommands.ts";
import { newId } from "../model/ids.ts";
import { faceWorld, type WorldPlane } from "../model/transforms.ts";
import type { Vec3 } from "../model/types.ts";
import { type Candidates, partCandidates, snapOnPlane } from "../snapping/snap.ts";
import { planeFrom, rayOnPlane } from "./createMath.ts";
import { forView } from "./sectionSnap.ts";
import type { Tool, ToolContext, ToolPointer } from "./tool.ts";

const AXES = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] } as const;

export function mirrorTool(ctx: ToolContext): Tool {
  const { store, ui, selection } = ctx.session;
  const [axis, setAxis] = createSignal<keyof typeof AXES | undefined>(undefined, {
    ownedWrite: true,
  });
  const [first, setFirst] = createSignal<WorldPlane | undefined>(undefined, { ownedWrite: true });
  let candidates: { model: unknown; c: Candidates } | undefined;

  const sources = () => selection.instances().filter((id) => store.current().instances[id]);

  const pointAt = (p: ToolPointer): Vector3 | undefined => {
    const m = store.current();
    const hit = p.hit();
    const dir = ctx.renderer.basisOf(p.vp).dir;
    const plane = planeFrom(hit?.point ?? new Vector3(...m.ucsOrigin), dir.clone().negate());
    const raw = rayOnPlane(
      plane,
      ctx.renderer.worldAt(p.vp, p.x, p.y),
      ctx.renderer.rayDir(p.vp, p.x, p.y),
    );
    if (!raw || p.shift) return raw;
    if (candidates?.model !== m)
      candidates = { model: m, c: partCandidates(m, Object.keys(m.instances)) };
    return snapOnPlane({
      raw,
      plane,
      pointer: { x: p.x, y: p.y },
      toScreen: (v) => ctx.renderer.toScreen(p.vp, v),
      candidates: forView(ctx, p.vp, candidates.c),
      unitsPerPx: ctx.renderer.frameOf(p.vp).unitsPerPx,
      step: m.settings.sliderStep,
      keepDepth: true,
    }).point;
  };

  const mirror = (point: Vector3, normal: Vector3) => {
    const src = sources();
    const before = store.current();
    const ids = Object.fromEntries(src.map((id) => [id, newId()]));
    const { command, args } = mirrorParts(
      src,
      point.toArray() as Vec3,
      normal.toArray() as Vec3,
      ids,
    );
    const r = store.dispatch(command, args);
    if (!r.ok) return void ui.notify(r.error, "error");
    void offerJointCopies(ctx.session, ids);
    const copies = Object.keys(store.current().instances).filter((id) => !before.instances[id]);
    selection.set(copies.map((id) => ({ kind: "inst" as const, id })));
    setFirst(undefined);
    setAxis(undefined);
  };

  return {
    id: "mirror",
    cursor: () => "crosshair",
    prompt: () => {
      if (!sources().length)
        return "Select the parts to mirror, then come back to Mirror; Esc leaves";
      const a = axis();
      if (a)
        return `Click a point: the mirror plane is ${a.toUpperCase()} = that point's ${a}; Esc goes back`;
      if (first())
        return "Shift-click the second face: the mirror plane is midway between them; Esc goes back";
      return "Click a face to mirror across it; Shift-click two faces for the plane between them; or press X, Y or Z and click a point";
    },
    onUp(p, click) {
      if (!click || !sources().length) return;
      const a = axis();
      if (a) {
        const at = pointAt(p);
        if (at) mirror(at, new Vector3(...AXES[a]));
        return;
      }
      const hit = p.hit();
      if (!hit?.face) return;
      const face = faceWorld(store.current(), hit.instId, hit.face);
      if (!p.shift) return mirror(face.point, face.normal);
      const f = first();
      if (!f) return void setFirst(face);
      if (Math.abs(Math.abs(f.normal.dot(face.normal)) - 1) > 1e-6)
        return void ui.notify("The two faces must be parallel.", "error");
      mirror(f.point.clone().add(face.point).multiplyScalar(0.5), f.normal);
    },
    onKey(e) {
      const k = e.key.toLowerCase();
      if (!e.ctrlKey && !e.metaKey && !e.altKey && (k === "x" || k === "y" || k === "z")) {
        setAxis(k);
        setFirst(undefined);
        return true;
      }
      if (e.key === "Escape" && (axis() || first())) {
        setAxis(undefined);
        setFirst(undefined);
        return true;
      }
      return false;
    },
    dispose: () => {
      setAxis(undefined);
      setFirst(undefined);
    },
  };
}
