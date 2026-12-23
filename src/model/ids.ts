/** IDs: 12-character base-36 strings, unique within a file (design §5.7). */

const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";
export const ID_LENGTH = 12;

/** A random ID from the platform's cryptographic generator. */
export function newId(): string {
  let id = "";
  while (id.length < ID_LENGTH) {
    const bytes = new Uint8Array(ID_LENGTH * 2);
    crypto.getRandomValues(bytes);
    // 252 = 7 × 36: drop values 252..255 so every character is equally likely.
    for (const b of bytes) if (b < 252 && id.length < ID_LENGTH) id += ALPHABET[b % 36];
  }
  return id;
}

/** A deterministic ID source, for tests and generated fixtures (mulberry32). */
export function seededIds(seed: number): () => string {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => {
    let id = "";
    for (let i = 0; i < ID_LENGTH; i++) id += ALPHABET[Math.floor(next() * 36)];
    return id;
  };
}

export function isId(value: string): boolean {
  return value.length === ID_LENGTH && /^[0-9a-z]+$/.test(value);
}
