/**
 * A small DXF R12 (AC1009) ASCII writer (design §13.3) [OUT-20]: POLYLINE, LINE, SOLID, CIRCLE
 * and TEXT on the layers VISIBLE, HIDDEN (dashed), DIM and TEXT. Paper coordinates (y down) are
 * flipped so y points up; the units go in $INSUNITS (1 inches, 4 millimeters).
 */

import type { Units, Vec2 } from "../model/types.ts";
import type { Layer, Prim } from "./sheets/primitives.ts";

const LAYERS: { name: Layer; color: number; ltype: string }[] = [
  { name: "VISIBLE", color: 7, ltype: "CONTINUOUS" },
  { name: "HIDDEN", color: 8, ltype: "HIDDEN" },
  { name: "DIM", color: 1, ltype: "CONTINUOUS" },
  { name: "TEXT", color: 7, ltype: "CONTINUOUS" },
];

/** R12 text: ⌀ as %%c, ° as %%d, ± as %%p; other non-ASCII as \U+XXXX; × and primes as ASCII. */
export function dxfText(s: string): string {
  const map: Record<string, string> = {
    "⌀": "%%c",
    "°": "%%d",
    "±": "%%p",
    "×": "x",
    "″": '"',
    "′": "'",
    "−": "-",
    "–": "-",
    "…": "...",
  };
  let out = "";
  for (const ch of s.replace(/[\r\n]+/g, " ")) {
    const code = ch.codePointAt(0) ?? 32;
    if (map[ch]) out += map[ch];
    else if (code < 32) out += " ";
    else if (code < 127) out += ch;
    else out += `\\U+${code.toString(16).toUpperCase().padStart(4, "0")}`;
  }
  return out;
}

const num = (v: number) => {
  const r = Math.round(v * 1e6) / 1e6;
  return Object.is(r, -0) ? "0" : String(r);
};

/** Write primitives on a page of `size` (paper units) as DXF R12. */
export function toDxf(prims: readonly Prim[], size: Vec2, units: Units): string {
  const out: string[] = [];
  const g = (code: number, value: string | number) => {
    out.push(String(code), typeof value === "number" ? num(value) : value);
  };
  const flip = (p: Vec2): Vec2 => [p[0], size[1] - p[1]];
  const dash = units === "mm" ? 3 : 0.12;

  g(0, "SECTION");
  g(2, "HEADER");
  g(9, "$ACADVER");
  g(1, "AC1009");
  g(9, "$DWGCODEPAGE");
  g(3, "ANSI_1252");
  g(9, "$INSUNITS");
  g(70, units === "mm" ? 4 : 1);
  g(9, "$MEASUREMENT");
  g(70, units === "mm" ? 1 : 0);
  g(9, "$EXTMIN");
  g(10, 0);
  g(20, 0);
  g(9, "$EXTMAX");
  g(10, size[0]);
  g(20, size[1]);
  g(9, "$LTSCALE");
  g(40, 1);
  g(0, "ENDSEC");

  g(0, "SECTION");
  g(2, "TABLES");
  g(0, "TABLE");
  g(2, "LTYPE");
  g(70, 2);
  g(0, "LTYPE");
  g(2, "CONTINUOUS");
  g(70, 0);
  g(3, "Solid line");
  g(72, 65);
  g(73, 0);
  g(40, 0);
  g(0, "LTYPE");
  g(2, "HIDDEN");
  g(70, 0);
  g(3, "Hidden __ __ __");
  g(72, 65);
  g(73, 2);
  g(40, dash * 1.5);
  g(49, dash);
  g(49, -dash / 2);
  g(0, "ENDTAB");
  g(0, "TABLE");
  g(2, "LAYER");
  g(70, LAYERS.length);
  for (const l of LAYERS) {
    g(0, "LAYER");
    g(2, l.name);
    g(70, 0);
    g(62, l.color);
    g(6, l.ltype);
  }
  g(0, "ENDTAB");
  g(0, "ENDSEC");

  g(0, "SECTION");
  g(2, "ENTITIES");
  for (const p of prims) {
    switch (p.kind) {
      case "poly": {
        if (p.points.length === 2 && !p.closed) {
          const [a, b] = p.points.map(flip) as [Vec2, Vec2];
          g(0, "LINE");
          g(8, p.layer);
          g(10, a[0]);
          g(20, a[1]);
          g(30, 0);
          g(11, b[0]);
          g(21, b[1]);
          g(31, 0);
          break;
        }
        g(0, "POLYLINE");
        g(8, p.layer);
        g(66, 1);
        g(10, 0);
        g(20, 0);
        g(30, 0);
        g(70, p.closed ? 1 : 0);
        for (const q of p.points) {
          const [x, y] = flip(q);
          g(0, "VERTEX");
          g(8, p.layer);
          g(10, x);
          g(20, y);
          g(30, 0);
        }
        g(0, "SEQEND");
        g(8, p.layer);
        break;
      }
      case "tri": {
        const [a, b, c] = p.points.map(flip) as [Vec2, Vec2, Vec2];
        g(0, "SOLID");
        g(8, p.layer);
        g(10, a[0]);
        g(20, a[1]);
        g(30, 0);
        g(11, b[0]);
        g(21, b[1]);
        g(31, 0);
        g(12, c[0]);
        g(22, c[1]);
        g(32, 0);
        g(13, c[0]);
        g(23, c[1]);
        g(33, 0);
        break;
      }
      case "circle": {
        const [x, y] = flip(p.center);
        g(0, "CIRCLE");
        g(8, p.layer);
        g(10, x);
        g(20, y);
        g(30, 0);
        g(40, p.r);
        break;
      }
      case "text": {
        if (!p.text.trim()) break;
        const [x, y] = flip(p.at);
        g(0, "TEXT");
        g(8, p.layer);
        g(10, x);
        g(20, y);
        g(30, 0);
        g(40, p.height);
        g(1, dxfText(p.text));
        if (p.angle) g(50, -p.angle);
        if (p.align === "middle") {
          g(72, 1);
          g(11, x);
          g(21, y);
          g(31, 0);
        }
        break;
      }
    }
  }
  g(0, "ENDSEC");
  g(0, "EOF");
  return `${out.join("\r\n")}\r\n`;
}
