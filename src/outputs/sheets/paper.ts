/** Paper sizes [OUT-04], in inches; sheets use the model's units, so metric papers convert. */

import type { Sheet, Units } from "../../model/types.ts";

export const PAPERS: { id: string; label: string; in: [number, number] }[] = [
  { id: "letter", label: "Letter (8 1/2 × 11)", in: [8.5, 11] },
  { id: "legal", label: "Legal (8 1/2 × 14)", in: [8.5, 14] },
  { id: "tabloid", label: "Tabloid (11 × 17)", in: [11, 17] },
  { id: "a4", label: "A4 (210 × 297 mm)", in: [210 / 25.4, 297 / 25.4] },
  { id: "a3", label: "A3 (297 × 420 mm)", in: [297 / 25.4, 420 / 25.4] },
];

/** The paper's width and height in the model's units, for its orientation. */
export function paperSize(
  sheet: Pick<Sheet, "paper" | "orientation">,
  units: Units,
): [number, number] {
  const p = PAPERS.find((x) => x.id === sheet.paper) ?? (PAPERS[0] as (typeof PAPERS)[number]);
  const k = units === "mm" ? 25.4 : 1;
  const [short, long] = [p.in[0] * k, p.in[1] * k];
  return sheet.orientation === "landscape" ? [long, short] : [short, long];
}

/** Default paper for new sheets: Letter in inch models, A4 in metric ones. */
export const defaultPaper = (units: Units) => (units === "mm" ? "a4" : "letter");
