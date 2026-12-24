/**
 * SVG export (design §13.3) [OUT-20]: primitives on a page sized in inches or millimeters, with
 * the viewBox in the same units, so the file opens true to scale. Layers become groups.
 */

import type { Units, Vec2 } from "../model/types.ts";
import type { Layer, Prim } from "./sheets/primitives.ts";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const n = (v: number) => String(Math.round(v * 1e4) / 1e4);

export function toSvg(prims: readonly Prim[], size: Vec2, units: Units, title?: string): string {
  const k = units === "mm" ? 25.4 : 1;
  const u = units === "mm" ? "mm" : "in";
  const stroke: Record<Layer, string> = {
    VISIBLE: `stroke-width="${n(0.012 * k)}"`,
    HIDDEN: `stroke-width="${n(0.008 * k)}" stroke-dasharray="${n(0.06 * k)} ${n(0.04 * k)}"`,
    DIM: `stroke-width="${n(0.008 * k)}"`,
    TEXT: `stroke-width="${n(0.008 * k)}"`,
  };
  const groups = new Map<Layer, string[]>();
  for (const p of prims) {
    const list = groups.get(p.layer) ?? [];
    groups.set(p.layer, list);
    switch (p.kind) {
      case "poly":
        list.push(
          `<path d="M${p.points.map((q) => `${n(q[0])} ${n(q[1])}`).join("L")}${p.closed ? "Z" : ""}"/>`,
        );
        break;
      case "tri":
        list.push(
          `<path d="M${p.points.map((q) => `${n(q[0])} ${n(q[1])}`).join("L")}Z" fill="#000" stroke="none"/>`,
        );
        break;
      case "circle":
        list.push(
          `<circle cx="${n(p.center[0])}" cy="${n(p.center[1])}" r="${n(p.r)}" fill="#000" stroke="none"/>`,
        );
        break;
      case "text": {
        if (!p.text) break;
        const rot = p.angle ? ` transform="rotate(${n(p.angle)} ${n(p.at[0])} ${n(p.at[1])})"` : "";
        const anchor = p.align === "middle" ? ` text-anchor="middle"` : "";
        list.push(
          `<text x="${n(p.at[0])}" y="${n(p.at[1])}" font-size="${n(p.height)}"${anchor}${rot} fill="#000" stroke="none">${esc(p.text)}</text>`,
        );
        break;
      }
    }
  }
  const body = (["HIDDEN", "VISIBLE", "DIM", "TEXT"] as Layer[])
    .filter((l) => groups.get(l)?.length)
    .map((l) => `<g id="${l}" ${stroke[l]}>\n${groups.get(l)?.join("\n")}\n</g>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${n(size[0])}${u}" height="${n(size[1])}${u}" viewBox="0 0 ${n(size[0])} ${n(size[1])}" font-family="sans-serif" fill="none" stroke="#000" stroke-linecap="round">
${title ? `<title>${esc(title)}</title>\n` : ""}<rect x="0" y="0" width="${n(size[0])}" height="${n(size[1])}" fill="#fff" stroke="none"/>
${body}
</svg>
`;
}
