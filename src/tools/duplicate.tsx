/**
 * The Duplicate tool [DUP-01, DUP-04]: with parts selected, drag from any point to where the copy
 * goes (snapping to corners, midpoints and faces), or type X, Y, Z and, optionally, an angle about
 * world Z through the selection's center. The copies are linked to their sources and selected.
 */

import { createSignal } from "solid-js";
import { Box3, Vector3 } from "three";
import { offerJointCopies } from "../app/jointCopy.ts";
import { duplicateLinked, moveRotateMatrix } from "../commands/linkCommands.ts";
import { newId } from "../model/ids.ts";
import { matrixToAffine, worldBox } from "../model/transforms.ts";
import type { InstId, Model, Vec3 } from "../model/types.ts";
import { type Candidates, partCandidates, snapOnPlane } from "../snapping/snap.ts";
import { planeFrom, rayOnPlane } from "./createMath.ts";
import { forView } from "./sectionSnap.ts";
import type { Tool, ToolContext, ToolPointer } from "./tool.ts";

export function duplicateTool(ctx: ToolContext): Tool {
  const { store, ui, selection } = ctx.session;
  const [moved, setMoved] = createSignal<Vec3 | undefined>(undefined, { ownedWrite: true });
  let start: Vector3 | undefined;
  let candidates: Candidates | undefined;
  let previewing = false;
  let before: Model | undefined;
  /** Stable IDs for the copies while a drag previews them. */
  let ids: Record<InstId, InstId> | undefined;

  const sources = () => selection.instances().filter((id) => store.current().instances[id]);
  const center = (m: Model, ids: InstId[]) => {
    const b = new Box3();
    for (const id of ids) b.union(worldBox(m, id));
    return b.getCenter(new Vector3());
  };
  const pointAt = (p: ToolPointer, through: Vector3): Vector3 | undefined => {
    const m = store.current();
    const dir = ctx.renderer.basisOf(p.vp).dir;
    const plane = planeFrom(through, dir.clone().negate());
    const raw = rayOnPlane(
      plane,
      ctx.renderer.worldAt(p.vp, p.x, p.y),
      ctx.renderer.rayDir(p.vp, p.x, p.y),
    );
    if (!raw || p.shift) return raw;
    candidates ??= partCandidates(m, Object.keys(m.instances));
    return snapOnPlane({
      raw,
      plane,
      pointer: { x: p.x, y: p.y },
      toScreen: (v) => ctx.renderer.toScreen(p.vp, v),
      candidates: forView(ctx, p.vp, candidates),
      unitsPerPx: ctx.renderer.frameOf(p.vp).unitsPerPx,
      step: m.settings.sliderStep,
      keepDepth: true,
    }).point;
  };
  const args = (delta: Vec3, angle = 0) => {
    const src = sources();
    const base = before ?? store.current();
    return {
      insts: src,
      ids,
      transform: matrixToAffine(
        moveRotateMatrix(delta, angle, center(base, src).toArray() as Vec3),
      ),
    };
  };
  const selectCopies = (from: Model) => {
    const now = store.current();
    const copies = Object.keys(now.instances).filter((id) => !from.instances[id]);
    if (copies.length) selection.set(copies.map((id) => ({ kind: "inst" as const, id })));
  };
  const reset = () => {
    if (previewing) store.cancel();
    previewing = false;
    start = undefined;
    candidates = undefined;
    before = undefined;
    ids = undefined;
    setMoved(undefined);
  };

  return {
    id: "duplicate",
    cursor: () => "copy",
    prompt: () => {
      if (!sources().length)
        return "Select the parts to copy, then come back to Duplicate; Esc leaves";
      const d = moved();
      const fmt = (v: number) => (Math.round(v * 1000) / 1000).toString();
      return d
        ? `Copy by ${d.map(fmt).join(", ")} — release to place; type X, Y, Z for an exact one; Esc cancels`
        : "Drag from a point to where the copy goes, or type X, Y, Z (and an angle); Esc leaves";
    },
    onDown(p) {
      if (!sources().length) return;
      const hit = p.hit();
      start = pointAt(p, hit?.point ?? center(store.current(), sources()));
      before = store.current();
      ids = Object.fromEntries(sources().map((id) => [id, newId()]));
    },
    onDrag(p) {
      if (!start) return;
      const at = pointAt(p, start);
      if (!at) return;
      const d = at
        .clone()
        .sub(start)
        .toArray()
        .map((v) => Math.round(v * 1e6) / 1e6 + 0) as Vec3;
      if (!previewing) {
        store.beginPreview();
        previewing = true;
      }
      store.preview(duplicateLinked, args(d));
      setMoved(d);
    },
    onUp(_p, click) {
      if (!previewing || click) return reset();
      const from = before ?? store.current();
      const copies = ids ?? {};
      store.commit();
      previewing = false;
      reset();
      selectCopies(from);
      void offerJointCopies(ctx.session, copies);
    },
    onKey(e) {
      if (e.key === "Escape" && (previewing || start)) {
        reset();
        return true;
      }
      return false;
    },
    onCancel: reset,
    entry: () => (sources().length ? { labels: ["X", "Y", "Z", "Angle"] } : undefined),
    onEntry(values) {
      reset();
      const [x = 0, y = 0, z = 0, angle = 0] = values;
      const from = store.current();
      ids = Object.fromEntries(sources().map((id) => [id, newId()]));
      const copies = ids;
      const r = store.dispatch(duplicateLinked, args([x, y, z], angle));
      ids = undefined;
      if (!r.ok) return void ui.notify(r.error, "error");
      selectCopies(from);
      void offerJointCopies(ctx.session, copies);
    },
    dispose: reset,
  };
}
