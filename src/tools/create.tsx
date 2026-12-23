/**
 * The Create tool (design §8.1) [SEL-01..07, PART-01..03, PART-08..10]: press on a face or in empty
 * space, drag a rectangle, release. The kind, stock size and material come from the toolbar.
 */

import { createSignal } from "solid-js";
import {
  BoxGeometry,
  CylinderGeometry,
  EdgesGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Vector3,
} from "three";
import { createPart } from "../commands/partCommands.ts";
import { formatForSettings } from "../model/format.ts";
import { newId } from "../model/ids.ts";
import { placementMatrix, worldMatrix } from "../model/transforms.ts";
import { project } from "../render/projection.ts";
import { isStandard } from "../render/views.ts";
import { OverlayText } from "../ui/overlay/overlays.tsx";
import {
  choosePlane,
  type DrawPlane,
  type NewPartGeometry,
  partFromRect,
  type Rect,
  rayOnPlane,
  snapTo,
  toPlane,
} from "./createMath.ts";
import type { Tool, ToolContext, ToolPointer } from "./tool.ts";

const KIND_LABEL = { board: "board", panel: "panel", cylinder: "dowel", solid: "tile" } as const;
const PREVIEW_COLOR = 0x5aa9e6;

export function createTool(ctx: ToolContext): Tool {
  const { store, ui, selection } = ctx.session;
  let plane: DrawPlane | undefined;
  let rect: Rect | undefined;
  const [dragging, setDragging] = createSignal(false, { ownedWrite: true });
  const [preview, setPreview] = createSignal<NewPartGeometry | undefined>(undefined, {
    ownedWrite: true,
  });

  // The ghost part, drawn in the overlay scene.
  const ghost = new Group();
  ghost.visible = false;
  ghost.matrixAutoUpdate = false;
  const fill = new MeshBasicMaterial({
    color: PREVIEW_COLOR,
    transparent: true,
    opacity: 0.25,
    depthWrite: false,
  });
  const line = new LineBasicMaterial({ color: PREVIEW_COLOR });
  const box = new BoxGeometry(1, 1, 1).translate(0.5, 0.5, 0.5);
  const cyl = new CylinderGeometry(0.5, 0.5, 1, 24).rotateZ(-Math.PI / 2).translate(0.5, 0.5, 0.5);
  const boxMesh = new Mesh(box, fill);
  const boxEdges = new LineSegments(new EdgesGeometry(box), line);
  const cylMesh = new Mesh(cyl, fill);
  const cylEdges = new LineSegments(new EdgesGeometry(cyl, 30), line);
  ghost.add(boxMesh, boxEdges, cylMesh, cylEdges);
  ctx.renderer.overlay.add(ghost);

  const settings = () => store.current().settings;
  const fmt = (v: number) => formatForSettings(v, settings(), { withUnit: true });
  const spec = () => ui.create();

  const planePoint = (p: ToolPointer) => {
    if (!plane) return undefined;
    const ray = ctx.renderer.worldAt(p.vp, p.x, p.y);
    const at = rayOnPlane(plane, ray, ctx.renderer.basisOf(p.vp).dir);
    if (!at) return undefined;
    const c = toPlane(plane, at);
    // Increment snapping [SEL-18]; Shift turns it off.
    const step = p.shift ? 0 : settings().sliderStep;
    return { a: snapTo(c.a, step), b: snapTo(c.b, step) };
  };

  const showGhost = (g: NewPartGeometry | undefined) => {
    setPreview(g);
    ghost.visible = !!g;
    if (g) {
      const cylinder = "diameter" in g.shape;
      const size = cylinder
        ? [
            g.shape.length,
            (g.shape as { diameter: number }).diameter,
            (g.shape as { diameter: number }).diameter,
          ]
        : [
            g.shape.length,
            (g.shape as { width: number }).width,
            (g.shape as { thickness: number }).thickness,
          ];
      ghost.matrix
        .copy(placementMatrix(g.placement))
        .multiply(new Matrix4().makeScale(size[0] ?? 1, size[1] ?? 1, size[2] ?? 1));
      ghost.matrixWorldNeedsUpdate = true;
      boxMesh.visible = boxEdges.visible = !cylinder;
      cylMesh.visible = cylEdges.visible = cylinder;
    }
    ctx.renderer.requestRender();
  };

  const update = () => {
    showGhost(plane && rect ? partFromRect(spec().kind, spec().size, plane, rect) : undefined);
  };

  const reset = () => {
    plane = undefined;
    rect = undefined;
    setDragging(false);
    showGhost(undefined);
  };

  const commit = (g: NewPartGeometry | undefined) => {
    reset();
    if (!g) return;
    const ids = { def: newId(), inst: newId() };
    const s = spec();
    const r = store.dispatch(createPart, {
      kind: s.kind,
      shape: g.shape,
      placement: g.placement,
      material: s.material,
      ids,
    } as Parameters<typeof createPart.apply>[1]);
    if (!r.ok) ui.notify(r.error, "error");
    else selection.set([{ kind: "inst", id: ids.inst }]);
  };

  return {
    id: "create",
    cursor: () => "crosshair",
    prompt: () => {
      const s = spec();
      const what = `${KIND_LABEL[s.kind]} (${fmt(s.size)}${s.kind === "cylinder" ? " diameter" : " thick"})`;
      return dragging()
        ? "Release to create; type L, W for an exact size; Shift: no snapping; Esc cancels"
        : `Drag a rectangle to create a ${what}; start on a face to sit on it`;
    },
    onDown(p) {
      const hit = p.hit();
      const m = store.current();
      const dir = ctx.renderer.basisOf(p.vp).dir;
      let face: Parameters<typeof choosePlane>[3];
      if (hit) {
        // Grid lines up with the UCS: the plane origin is the UCS origin projected onto the face.
        const ucs = new Vector3(...m.ucsOrigin);
        const point = ucs.addScaledVector(hit.normal, -ucs.clone().sub(hit.point).dot(hit.normal));
        const world = worldMatrix(m, hit.instId);
        const along = new Vector3().setFromMatrixColumn(world, 0).normalize();
        const alt = new Vector3().setFromMatrixColumn(world, 1).normalize();
        face = {
          point,
          normal: hit.normal.clone(),
          along: Math.abs(along.dot(hit.normal)) < 0.5 ? along : alt,
        };
      }
      plane = choosePlane(dir, isStandard(p.vp.kind), m.ucsOrigin, face);
      const c = planePoint(p);
      if (!c) {
        plane = undefined;
        return;
      }
      rect = { a0: c.a, b0: c.b, a1: c.a, b1: c.b };
    },
    onDrag(p) {
      const c = planePoint(p);
      if (!rect || !c) return;
      rect = { ...rect, a1: c.a, b1: c.b };
      setDragging(true);
      update();
    },
    onUp(_p, click) {
      if (click || !plane || !rect) return reset();
      commit(partFromRect(spec().kind, spec().size, plane, rect));
    },
    onKey(e) {
      if (e.key === "Escape" && (dragging() || plane)) {
        reset();
        return true;
      }
      return false;
    },
    onCancel: reset,
    entry: () =>
      dragging() ? { labels: spec().kind === "cylinder" ? ["Length"] : ["L", "W"] } : undefined,
    onEntry(values) {
      if (!plane || !rect) return;
      const da = rect.a1 - rect.a0;
      const db = rect.b1 - rect.b0;
      const sa = Math.sign(da) || 1;
      const sb = Math.sign(db) || 1;
      const [length = 0, width] = values;
      const aLonger = Math.abs(da) >= Math.abs(db);
      const across = width ?? Math.min(Math.abs(da), Math.abs(db));
      const r: Rect = aLonger
        ? { ...rect, a1: rect.a0 + sa * length, b1: rect.b0 + sb * across }
        : { ...rect, b1: rect.b0 + sb * length, a1: rect.a0 + sa * across };
      commit(partFromRect(spec().kind, spec().size, plane, r));
    },
    overlay: (props) => {
      // Live size next to the ghost [SEL-04].
      const label = () => {
        const g = preview();
        if (!g) return undefined;
        const m = placementMatrix(g.placement);
        const c = new Vector3(
          g.along.length / 2,
          ("width" in g.shape ? g.shape.width : g.shape.diameter) / 2,
          0,
        ).applyMatrix4(m);
        const s = project(props.proj, c.x, c.y, c.z);
        const text =
          spec().kind === "cylinder"
            ? fmt(g.along.length)
            : `${fmt(g.along.length)} × ${fmt(g.along.width)}`;
        return { ...s, text };
      };
      return (
        <>
          {label() ? (
            <OverlayText
              x={label()?.x ?? 0}
              y={label()?.y ?? 0}
              size={settings().dimTextSize}
              class="create-size"
            >
              {label()?.text}
            </OverlayText>
          ) : null}
        </>
      );
    },
    dispose() {
      reset();
      ctx.renderer.overlay.remove(ghost);
      for (const g of [box, cyl, boxEdges.geometry, cylEdges.geometry]) g.dispose();
      fill.dispose();
      line.dispose();
    },
  };
}
