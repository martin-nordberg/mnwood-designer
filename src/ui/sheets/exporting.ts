/**
 * SVG and DXF export of sheets, single views at 1:1 and part outlines [OUT-20]. Line work is
 * loaded from the worker first; the files come from the same primitives, so they match.
 */

import type { Session } from "../../app/session.ts";
import type { InstId, Model, Sheet, SheetView, Vec2 } from "../../model/types.ts";
import type { ViewLines } from "../../outputs/drawing/hlr.ts";
import { toDxf } from "../../outputs/dxf.ts";
import { sheetsOf } from "../../outputs/sheets/layout.ts";
import { paperSize } from "../../outputs/sheets/paper.ts";
import { type Prim, primBounds, sheetPrims, viewPrims } from "../../outputs/sheets/primitives.ts";
import { toSvg } from "../../outputs/svg.ts";
import { FILE_TYPES, saveText } from "../saveText.ts";
import { createLineWork, type LineWork } from "./lineWork.ts";

export type VectorFormat = "svg" | "dxf";

function write(prims: Prim[], size: Vec2, model: Model, format: VectorFormat, title: string) {
  return format === "svg"
    ? toSvg(prims, size, model.settings.units, title)
    : toDxf(prims, size, model.settings.units);
}

/** A sheet as SVG or DXF, at its paper size. */
export async function sheetFile(
  model: Model,
  sheet: Sheet,
  lines: LineWork,
  format: VectorFormat,
): Promise<string> {
  const loaded = new Map<SheetView, ViewLines>();
  await Promise.all(sheet.views.map(async (v) => loaded.set(v, await lines.load(model, v))));
  const all = sheetsOf(model);
  const index = Math.max(
    0,
    all.findIndex((s) => s.id === sheet.id),
  );
  const prims = sheetPrims(model, sheet, index, all.length, (v) => loaded.get(v));
  return write(
    prims,
    paperSize(sheet, model.settings.units),
    model,
    format,
    `${model.meta.title}: ${sheet.name}`,
  );
}

/** One view at 1:1 on a page just big enough for it, with a small margin. */
export async function viewFile(
  model: Model,
  view: SheetView,
  lines: LineWork,
  format: VectorFormat,
  options: { dims?: boolean; title?: string } = {},
): Promise<string> {
  const l = await lines.load(model, view);
  const v0: SheetView = { ...view, scale: 1, position: [0, 0] };
  const prims0 = viewPrims(model, v0, l, { dims: options.dims });
  const [x0, y0, x1, y1] = primBounds(prims0);
  const margin = model.settings.units === "mm" ? 10 : 0.375;
  const v: SheetView = { ...v0, position: [margin - x0, margin - y0] };
  const prims = viewPrims(model, v, l, { dims: options.dims });
  const size: Vec2 = [x1 - x0 + 2 * margin, y1 - y0 + 2 * margin];
  return write(prims, size, model, format, options.title ?? model.meta.title);
}

export async function saveVector(
  session: Session,
  name: string,
  format: VectorFormat,
  make: () => Promise<string>,
) {
  try {
    const text = await make();
    const r = await saveText(name, FILE_TYPES[format], text);
    if (r === "saved") session.ui.notify(`Exported ${name}${FILE_TYPES[format].ext}`);
  } catch (e) {
    session.ui.notify(`The export failed: ${e instanceof Error ? e.message : String(e)}`, "error");
  }
}

/** A part's face outline at 1:1, looking at its T+ face, without dimensions [OUT-20]. */
export function exportOutline(session: Session, inst: InstId, format: VectorFormat) {
  const model = session.store.model();
  const i = model.instances[inst];
  if (!i) return Promise.resolve();
  const view: SheetView = {
    id: "outline",
    source: "top",
    scope: i.defId,
    scale: 1,
    position: [0, 0],
    dimOverrides: {},
    hideHidden: true,
  };
  const lines = createLineWork(session);
  return saveVector(session, `${i.name} outline`, format, () =>
    viewFile(model, view, lines, format, { dims: false, title: `${i.name} outline` }),
  );
}
