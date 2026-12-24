/** Woodworker names for joint types, part kinds, faces and edges [DP-05]. */

import type { EdgeName, FaceName, JointTypeId, PartKind } from "../../model/types.ts";

export const JOINT_NAMES: Record<JointTypeId, string> = {
  butt: "Butt joint",
  dowel: "Dowel joint",
  mortiseTenon: "Mortise and tenon",
  throughMortiseTenon: "Through mortise and tenon",
  looseTenon: "Loose tenon",
  throughDovetail: "Through dovetail",
  halfBlindDovetail: "Half-blind dovetail",
  secretMiteredDovetail: "Secret mitered dovetail",
  splinedMiter: "Splined miter",
  dado: "Dado",
  groove: "Groove",
  rabbet: "Rabbet",
  miter: "Miter",
  halfLap: "Lap joint",
  miteredHalfLap: "Mitered half lap",
  bridle: "Bridle joint",
  boxJoint: "Box joint",
  tongueGroove: "Tongue and groove",
  copeStick: "Cope and stick",
  pocketScrew: "Pocket screws",
  knockDown: "Knock-down fastener",
  bedBolt: "Bed bolt",
  camLock: "Cam lock",
  slidingDovetail: "Sliding dovetail",
  biscuit: "Biscuit joint",
  lockingRabbet: "Locking rabbet",
  drawbore: "Drawbored mortise and tenon",
  tuskTenon: "Tusk tenon",
};

export const KIND_NAMES: Record<PartKind, string> = {
  board: "Board",
  panel: "Sheet panel",
  cylinder: "Cylinder",
  turned: "Turned part",
  profile: "Shaped part",
  bentLam: "Bent lamination",
  solid: "Tile or glass",
  hardware: "Hardware",
};

const FACE_WORDS: Record<FaceName, string> = {
  "L-": "start end",
  "L+": "far end",
  "W-": "back edge",
  "W+": "front edge",
  "T-": "bottom face",
  "T+": "top face",
};

export const faceLabel = (f: FaceName) => `${FACE_WORDS[f]} (${f})`;
export const edgeLabel = (e: EdgeName) => e;

/** "tenonThickness" → "Tenon thickness". */
export function paramLabel(key: string): string {
  const words = key.replace(/([A-Z])/g, " $1").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
