/**
 * Triangle provenance (design §7.2). Each evaluated mesh carries a tag per triangle, an index
 * into the mesh's tag table. Entries for joints and shaping ops refer to positions in the
 * evaluation inputs, not IDs, so linked copies with the same key share one table; each instance
 * maps positions back to its own joint IDs.
 */

import { FACE_NAMES, type FaceName } from "../model/types.ts";

export type TagInfo =
  | { kind: "none" }
  | { kind: "face"; face: FaceName }
  | { kind: "surface" } // a cylinder's round side
  | { kind: "joint"; index: number; role: "add" | "cut" }
  | { kind: "shaping"; index: number };

/** Fixed tags: 0 = none, 1..6 = blank faces in FACE_NAMES order, 7 = round surface. */
export const TAG_NONE = 0;
export const TAG_SURFACE = 7;
/** Kernel tag for every blank triangle, before they're split by face. */
export const TAG_BLANK = 8;
export const FIRST_DYNAMIC_TAG = 9;

export const faceTag = (face: FaceName) => FACE_NAMES.indexOf(face) + 1;

export function baseTagTable(): TagInfo[] {
  return [
    { kind: "none" },
    ...FACE_NAMES.map((face) => ({ kind: "face", face }) as TagInfo),
    { kind: "surface" },
    { kind: "none" }, // TAG_BLANK never survives classification
  ];
}

export function faceOfTag(table: readonly TagInfo[], tag: number): FaceName | undefined {
  const t = table[tag];
  return t?.kind === "face" ? t.face : undefined;
}
