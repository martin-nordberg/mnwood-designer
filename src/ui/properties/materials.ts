/** Material lists for pickers [MAT-01..04]. */

import { NONWOOD, SHEET_MATERIALS, SPECIES } from "../../data/index.ts";
import type { MaterialRef } from "../../model/types.ts";

export const MATERIAL_GROUPS = [
  {
    kind: "species" as const,
    label: "Wood",
    items: [...SPECIES].sort(
      (a, b) => Number(!!b.core) - Number(!!a.core) || a.name.localeCompare(b.name),
    ),
  },
  { kind: "sheet" as const, label: "Sheet goods", items: SHEET_MATERIALS },
  { kind: "nonwood" as const, label: "Other", items: NONWOOD },
];

export const materialKey = (m: MaterialRef) => `${m.kind}:${m.id}`;

export function parseMaterialKey(key: string, quartersawn?: boolean): MaterialRef | undefined {
  const [kind, id] = key.split(":");
  if (!id) return undefined;
  if (kind === "species") return quartersawn ? { kind, id, quartersawn: true } : { kind, id };
  if (kind === "sheet" || kind === "nonwood") return { kind, id };
  return undefined;
}
