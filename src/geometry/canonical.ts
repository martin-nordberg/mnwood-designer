/** Canonical encoding and hashing for evaluation keys (design §5.7). */

/** Numbers are rounded to 1e-9 so floating-point noise doesn't change keys. */
const round = (x: number) => {
  const r = Math.round(x * 1e9) / 1e9;
  return r === 0 ? 0 : r;
};

/** JSON with sorted object keys and rounded numbers; undefined members are dropped. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === "boolean" || typeof value === "string")
    return JSON.stringify(value);
  if (typeof value === "number")
    return JSON.stringify(Number.isFinite(value) ? round(value) : null);
  if (Array.isArray(value))
    return `[${value.map((v) => (v === undefined ? "null" : canonicalJson(v))).join(",")}]`;
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  return "null";
}

const encoder = new TextEncoder();

/**
 * 64-bit FNV-1a over the UTF-8 bytes, as 16 hex digits. The state is four 16-bit limbs so
 * everything stays in exact float arithmetic (no BigInt). Prime 0x100000001b3 has limbs
 * (0x01b3, 0, 0x0100, 0), little-endian.
 */
export function fnv1a64(text: string): string {
  const bytes = encoder.encode(text);
  let h0 = 0x2325;
  let h1 = 0x8422;
  let h2 = 0x9ce4;
  let h3 = 0xcbf2;
  for (let i = 0; i < bytes.length; i++) {
    h0 ^= bytes[i] as number;
    const t0 = h0 * 0x1b3;
    let t1 = h1 * 0x1b3;
    let t2 = h2 * 0x1b3 + h0 * 0x100;
    const t3 = h3 * 0x1b3 + h1 * 0x100;
    t1 += t0 >>> 16;
    h0 = t0 & 0xffff;
    t2 += t1 >>> 16;
    h1 = t1 & 0xffff;
    h3 = (t3 + (t2 >>> 16)) & 0xffff;
    h2 = t2 & 0xffff;
  }
  const hex = (x: number) => x.toString(16).padStart(4, "0");
  return hex(h3) + hex(h2) + hex(h1) + hex(h0);
}

export const hashKey = (value: unknown) => fnv1a64(canonicalJson(value));
