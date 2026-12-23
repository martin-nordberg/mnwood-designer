/**
 * The Shape tool [SHAPE-01..03]: with Roundover or Chamfer chosen, click a part's edge; with
 * Taper, click the face to taper (Shift-click more faces of the same part for a two- or four-face
 * taper). The op goes on the part's definition, so linked and mirrored copies get it too
 * [SHAPE-14], and it's selected for editing in the properties.
 */

import { Vector3 } from "three";
import { addShaping, type NewShapingOp } from "../commands/partCommands.ts";
import { newId } from "../model/ids.ts";
import { bodySize, worldMatrix } from "../model/transforms.ts";
import type { InstId, Model, TaperFace } from "../model/types.ts";
import type { Tool, ToolContext, ToolPointer } from "./tool.ts";

const NAMES = { roundover: "Roundover", chamfer: "Chamfer", taper: "Taper" } as const;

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
      return t === "taper"
        ? "Taper: click the face to taper; Shift-click more faces of the part; Esc leaves"
        : `${NAMES[t]}: click an edge of a part; again on more edges to add them; Esc leaves`;
    },
    onHover(p) {
      if (ui.shapeType() === "taper") {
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
