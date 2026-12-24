/**
 * The Shape tool [SHAPE-01..03]: with Roundover or Chamfer chosen, click a part's edge; with
 * Taper, click the face to taper (Shift-click more faces of the same part for a two- or four-face
 * taper). The op goes on the part's definition, so linked and mirrored copies get it too
 * [SHAPE-14], and it's selected for editing in the properties.
 */

import { Vector3 } from "three";
import { addShaping, type NewShapingOp } from "../commands/partCommands.ts";
import { defaultHole, toFaceCoords } from "../geometry/holes.ts";
import { newId } from "../model/ids.ts";
import { bodySize, worldMatrix } from "../model/transforms.ts";
import type { ArcFace, InstId, Model, TaperFace } from "../model/types.ts";
import type { Tool, ToolContext, ToolPointer } from "./tool.ts";

const NAMES = {
  roundover: "Roundover",
  chamfer: "Chamfer",
  cove: "Cove",
  ogee: "Ogee",
  bead: "Bead",
  bevel: "Bevel",
  taper: "Taper",
  arc: "Arc",
  raisedPanel: "Raised panel",
  hole: "Hole",
} as const;

/** An arc a tenth of the length in from each end, rising a quarter of the width [SHAPE-07]. */
export function defaultArc(model: Model, inst: InstId, face: ArcFace): NewShapingOp {
  const i = model.instances[inst];
  const def = i && model.definitions[i.defId];
  const [L, W] = def ? bodySize(def) : [10, 4, 1];
  const q = model.settings.units === "in" ? 1 / 16 : 1;
  const r = (v: number) => Math.round(v / q) * q;
  return {
    type: "arc",
    face,
    curve: {
      start: [r(L * 0.1), 0],
      segs: [{ kind: "arc", via: [r(L / 2), r(W / 4)], to: [r(L * 0.9), 0] }],
    },
  };
}

/** A taper starts below the end that's higher in the world (a leg's top), a quarter down. */
export function defaultTaper(model: Model, inst: InstId, face: TaperFace): NewShapingOp {
  const i = model.instances[inst];
  const def = i && model.definitions[i.defId];
  const size = def ? bodySize(def) : [1, 1, 1];
  const up = new Vector3().setFromMatrixColumn(worldMatrix(model, inst), 0).z;
  const inch = model.settings.units === "in";
  const k = face[0] === "W" ? 1 : 2;
  const end = Math.round(((size[k] ?? 1) * 2) / 3 / (inch ? 1 / 16 : 1)) * (inch ? 1 / 16 : 1);
  return {
    type: "taper",
    faces: [face],
    startFrom: up < 0 ? "L-" : "L+",
    startOffset: Math.min((size[0] ?? 0) / 4, inch ? 6 : 150),
    endSize: k === 1 ? { w: end } : { t: end },
  };
}

export function shapeTool(ctx: ToolContext): Tool {
  const { store, ui, selection } = ctx.session;

  const editable = (id: InstId | undefined) => {
    const inst = id ? store.current().instances[id] : undefined;
    return inst && !inst.locked ? inst : undefined;
  };
  const add = (inst: InstId, op: NewShapingOp) => {
    const m = store.current();
    const def = m.instances[inst]?.defId;
    if (!def) return;
    const id = newId();
    const r = store.dispatch(addShaping, { def, op, id });
    if (!r.ok) return void ui.notify(r.error, "error");
    // The op that took it: the new one, or the one it joined.
    const ops = store.current().definitions[def]?.shaping ?? [];
    const target = ops.find((o) => o.id === id) ?? ops.findLast((o) => o.type === op.type);
    if (target) selection.set([{ kind: "shaping", inst, op: target.id }]);
  };
  const edgeAt = (p: ToolPointer) => ctx.picker?.edgeAt(p.x, p.y);

  return {
    id: "shape",
    cursor: () => "crosshair",
    prompt: () => {
      const t = ui.shapeType();
      if (t === "arc")
        return "Arc: click the edge face to cut the arc from (an apron's bottom edge); Esc leaves";
      if (t === "raisedPanel")
        return "Raised panel: click the face of a panel to raise; Esc leaves";
      if (t === "hole")
        return "Hole: click where on a face to bore it; set its size, depth and a row in the properties; Esc leaves";
      return t === "taper"
        ? "Taper: click the face to taper; Shift-click more faces of the part; Esc leaves"
        : `${NAMES[t]}: click an edge of a part; again on more edges to add them; Esc leaves`;
    },
    onHover(p) {
      const t = ui.shapeType();
      if (t === "taper" || t === "arc" || t === "raisedPanel" || t === "hole") {
        const h = p.hit();
        ui.setHover(h?.face ? { kind: "face", inst: h.instId, face: h.face } : undefined);
      } else {
        const e = edgeAt(p);
        ui.setHover(e?.edge ? { kind: "inst", id: e.instId } : undefined);
      }
    },
    onUp(p, click) {
      if (!click) return;
      const type = ui.shapeType();
      if (type === "arc") {
        const h = p.hit();
        if (!h?.face || !editable(h.instId)) return;
        if (h.face !== "W-" && h.face !== "W+")
          return void ui.notify("Click an edge face (W- or W+): the arc is cut from it.", "error");
        add(h.instId, defaultArc(store.current(), h.instId, h.face));
        return;
      }
      if (type === "raisedPanel") {
        const h = p.hit();
        if (!h?.face || !editable(h.instId)) return;
        if (h.face !== "T+" && h.face !== "T-")
          return void ui.notify("Click the panel's face (T+ or T-): that side is raised.", "error");
        add(h.instId, {
          type: "raisedPanel",
          face: h.face,
          style: "bevel",
          params: { bevel: { auto: true }, edge: { auto: true }, shoulder: { auto: true } },
        });
        return;
      }
      if (type === "hole") {
        const h = p.hit();
        if (!h?.face || !editable(h.instId)) return;
        const m = store.current();
        const inst = m.instances[h.instId];
        if (!inst) return;
        // The clicked point in the part's frame, on the step grid.
        const local = h.point.clone().applyMatrix4(worldMatrix(m, h.instId).invert());
        const step = m.settings.sliderStep || 1 / 16;
        const [u, v] = toFaceCoords(h.face, local.toArray()).map(
          (x) => Math.round(x / step) * step,
        ) as [number, number];
        const d = defaultHole(m.settings.units);
        add(h.instId, {
          type: "hole",
          face: h.face,
          shape: "round",
          at: [u, v],
          size: [d.diameter, d.diameter],
          depth: d.depth,
        });
        return;
      }
      if (type === "taper") {
        const h = p.hit();
        if (!h?.face || !editable(h.instId)) return;
        if (h.face[0] === "L")
          return void ui.notify("Taper a side face (W or T), not an end.", "error");
        add(h.instId, defaultTaper(store.current(), h.instId, h.face as TaperFace));
        return;
      }
      const e = edgeAt(p);
      if (!e?.edge || !editable(e.instId)) return;
      add(e.instId, {
        type,
        edges: [e.edge],
        params: { size: { auto: true } },
        stops: { autoAtJoints: true, clearance: 0 },
      });
    },
    onCancel: () => ui.setHover(undefined),
    dispose: () => ui.setHover(undefined),
  };
}
