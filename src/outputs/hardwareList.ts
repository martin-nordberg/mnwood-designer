/**
 * The hardware list (design §14.1) [HW-03]: hardware parts by item and size, the fasteners the
 * hardware joints call for, and non-wood parts (tile, glass), apart from the lumber cut list.
 */

import { materialInfo } from "../data/index.ts";
import { hardwareItem, hardwareSize } from "../hardware/catalog.ts";
import { jointHardware } from "../joints/contributions.ts";
import { bodySize } from "../model/transforms.ts";
import type { InstId, Model } from "../model/types.ts";
import { csvField } from "./cutlist.ts";

export interface HardwareRow {
  kind: "item" | "fastener" | "nonwood";
  name: string;
  qty: number;
  /** A catalog size's label, or sizes to format. */
  sizeLabel?: string;
  length?: number;
  width?: number;
  thickness?: number;
  diameter?: number;
  material: string;
  notes: string;
  insts: InstId[];
}

export function hardwareList(model: Model): HardwareRow[] {
  const units = model.settings.units;
  const items = new Map<string, HardwareRow>();
  const nonwood = new Map<string, HardwareRow>();
  for (const inst of Object.values(model.instances)) {
    const def = model.definitions[inst.defId];
    if (!def) continue;
    if (def.kind === "hardware") {
      const item = hardwareItem(def.shape.item);
      const size = item && hardwareSize(item, def.shape.size);
      const key = JSON.stringify([def.shape.item, def.shape.size, def.material]);
      const row = items.get(key) ?? {
        kind: "item" as const,
        name: item?.name ?? def.shape.item,
        qty: 0,
        sizeLabel: size?.label[units] ?? def.shape.size,
        material: materialInfo(def.material).name,
        notes: def.notes,
        insts: [],
      };
      row.qty++;
      row.insts.push(inst.id);
      items.set(key, row);
    } else if (def.kind === "solid") {
      const [length, width, thickness] = bodySize(def);
      const key = JSON.stringify([def.material, length, width, thickness]);
      const row = nonwood.get(key) ?? {
        kind: "nonwood" as const,
        name: inst.name.replace(/\s*\d+$/, ""),
        qty: 0,
        length,
        width,
        thickness,
        material: materialInfo(def.material).name,
        notes: def.notes,
        insts: [],
      };
      row.qty++;
      row.insts.push(inst.id);
      nonwood.set(key, row);
    }
  }
  const byName = (a: HardwareRow, b: HardwareRow) =>
    a.name.localeCompare(b.name) ||
    (a.sizeLabel ?? "").localeCompare(b.sizeLabel ?? "", undefined, { numeric: true });
  const fasteners: HardwareRow[] = jointHardware(model).map((h) => ({
    kind: "fastener",
    name: h.name,
    qty: h.count,
    ...(h.length !== undefined ? { length: h.length } : {}),
    ...(h.diameter !== undefined ? { diameter: h.diameter } : {}),
    material: "",
    notes: "From joints",
    insts: [],
  }));
  return [...[...items.values()].sort(byName), ...fasteners, ...[...nonwood.values()].sort(byName)];
}

/** "128 mm centers", "⌀1/4 × 2 1/2", "12 × 8 × 1/4". */
export function hardwareSizeText(r: HardwareRow, fmt: (v: number) => string): string {
  if (r.sizeLabel) return r.sizeLabel;
  if (r.kind === "nonwood")
    return `${fmt(r.length ?? 0)} × ${fmt(r.width ?? 0)} × ${fmt(r.thickness ?? 0)}`;
  const parts = [
    r.diameter !== undefined ? `⌀${fmt(r.diameter)}` : "",
    r.length !== undefined ? fmt(r.length) : "",
  ].filter(Boolean);
  return parts.join(" × ");
}

/** The hardware list as CSV (UTF-8 with a byte-order mark, CRLF line ends, RFC 4180). */
export function hardwareListCsv(rows: readonly HardwareRow[], fmt: (v: number) => string): string {
  const head = ["Item", "Qty", "Size", "Material", "Notes"];
  const lines = rows.map((r) =>
    [r.name, r.qty, hardwareSizeText(r, fmt), r.material, r.notes].map(csvField).join(","),
  );
  return `\uFEFF${[head.join(","), ...lines].join("\r\n")}\r\n`;
}
