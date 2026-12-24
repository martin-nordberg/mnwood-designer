/** The title block and parts table of a sheet [OUT-02]: their text, from the model. */

import { formatForSettings } from "../../model/format.ts";
import type { Model, Sheet } from "../../model/types.ts";
import { cutList } from "../cutlist.ts";
import { scaleLabel } from "./layout.ts";

export interface TitleRow {
  label: string;
  value: string;
}

/** Project, sheet, scale, date, units and drawn-by; the sheet's title block overrides each. */
export function titleBlockRows(
  model: Model,
  sheet: Sheet,
  index: number,
  count: number,
  today = new Date(),
): TitleRow[] {
  const tb = sheet.titleBlock;
  const scales = [...new Set(sheet.views.map((v) => v.scale))];
  const scale =
    scales.length === 1 ? scaleLabel(scales[0] as number) : scales.length ? "As shown" : "";
  const date = today.toISOString().slice(0, 10);
  return [
    { label: "Project", value: tb.project || model.meta.title || "Untitled" },
    { label: "Sheet", value: `${sheet.name} (${index + 1} of ${count})` },
    { label: "Scale", value: tb.scale || scale },
    { label: "Date", value: tb.date || date },
    { label: "Units", value: model.settings.units === "mm" ? "Millimeters" : "Inches" },
    { label: "Drawn by", value: tb.drawnBy ?? "" },
  ];
}

export interface PartsRow {
  label: string;
  name: string;
  qty: string;
  size: string;
  material: string;
}

/** The parts table: the cut list's parts and loose items, sizes as L × W × T. */
export function partsTableRows(model: Model): PartsRow[] {
  const fmt = (v: number) => formatForSettings(v, model.settings);
  return cutList(model).map((r) => ({
    label: r.label,
    name: r.name,
    qty: String(r.qty),
    size: r.round
      ? `⌀${fmt(r.width)} × ${fmt(r.length)}`
      : `${fmt(r.length)} × ${fmt(r.width)} × ${fmt(r.thickness)}`,
    material: r.material,
  }));
}
