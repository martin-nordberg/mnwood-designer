/**
 * Hardware joints (design §7.5) [HW-02, JOIN-14]: pocket screws, knock-down fasteners (a
 * connector bolt and cross dowel), bed bolts and cam locks. They bore the parts and list their
 * fasteners in the hardware list; the fasteners themselves aren't modeled. Frame coordinates as
 * in `types.ts`: n ≥ 0 inside the host, the guest's end (or edge) at n = 0.
 */

import { Matrix4, Vector3 } from "three";
import type { Units, Vec3 } from "../model/types.ts";
import { emptyBuild, type FrameSolid, type HardwareNeed, JOINT_BUILDERS } from "./build.ts";
import type { Contact } from "./contact.ts";
import { guestSection, roundDown } from "./params.ts";
import { range, SKIN } from "./types.ts";

const num = (v: unknown, fallback = 0) => (typeof v === "number" ? v : fallback);
type Dir = "u" | "v";

/** A frame point from (thin, wide, n). */
function at(s: { thin: Dir; wide: Dir }, thin: number, wide: number, n: number): Vec3 {
  return s.thin === "u" ? [thin, wide, n] : [wide, thin, n];
}

const rod = (from: Vec3, to: Vec3, radius: number): FrameSolid => ({
  kind: "rod",
  from,
  to,
  radius,
});

/** `count` places across the wide range, `margin` in from its ends (one: in the middle). */
export function spread(w: [number, number], count: number, margin: number): number[] {
  const n = Math.max(1, Math.round(count));
  if (n === 1) return [(w[0] + w[1]) / 2];
  const a = w[0] + Math.min(margin, (w[1] - w[0]) / 4);
  const b = w[1] - Math.min(margin, (w[1] - w[0]) / 4);
  return Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
}

/**
 * Which thin side of the guest is its T− face (where pockets and cams go by default), or T+
 * when `onTop`: "lo" or "hi" along the thin direction.
 */
function faceSide(c: Contact, thin: Dir, onTop: boolean): "lo" | "hi" {
  const toFrame = new Matrix4().copy(c.toGuest).invert();
  const t = new Vector3(0, 0, 1).transformDirection(toFrame);
  const along = thin === "u" ? t.x : t.y;
  // Guest +T points toward `hi` when along > 0; T− is then at `lo`.
  const minusAtLo = along > 0;
  return minusAtLo !== onTop ? "lo" : "hi";
}

/** Round a fastener length up to 1/4″ or 5 mm. */
const roundUp = (v: number, units: Units) => {
  const q = units === "in" ? 0.25 : 5;
  return Math.ceil(v / q - 1e-9) * q;
};

// ---- Pocket screws -------------------------------------------------------------------------------

const POCKET_ANGLE = (15 * Math.PI) / 180;

/** The usual pocket screw for stock this thick (Kreg's chart, rounded). */
export function pocketScrewLength(t: number, units: Units): number {
  const inch = units === "in" ? t : t / 25.4;
  const len = inch < 0.6 ? 0.75 : inch < 0.7 ? 1 : inch < 0.9 ? 1.25 : inch < 1.25 ? 1.5 : 2.5;
  return units === "in" ? len : Math.round(len * 25.4);
}

export const pocketScrewCount = (w: number, units: Units) => {
  const inch = units === "in" ? w : w / 25.4;
  return inch < 1.5 ? 1 : Math.max(2, Math.round(inch / 4) + 1);
};

/**
 * Pocket screws: a stepped hole drilled at 15° into the guest from its hidden face, coming out
 * in the middle of its end, and a pilot on into the host.
 */
JOINT_BUILDERS.pocketScrew = ({ contact: c, units }, p) => {
  const s = guestSection(c);
  const out = emptyBuild();
  const [t0, t1] = range(c, "guest", s.thin);
  const wide = range(c, "guest", s.wide);
  const mid = (t0 + t1) / 2;
  const side = faceSide(c, s.thin, p.onTop === true);
  const sign = side === "lo" ? -1 : 1;
  const inch = units === "in";
  const len = num(p.screwLength);
  const bore = inch ? 0.375 / 2 : 4.75;
  const shank = inch ? 0.09375 : 2.25;
  const pilot = inch ? 0.0625 : 1.5;
  // Into the guest: back along its length, toward the pocket face.
  const d = { thin: sign * Math.sin(POCKET_ANGLE), n: -Math.cos(POCKET_ANGLE) };
  const toFace = (t1 - t0) / 2 / Math.sin(POCKET_ANGLE);
  const seat = len * 0.45; // the screw's head seats this far up the hole from its exit
  for (const w of spread(wide, num(p.count, 1), inch ? 0.75 : 19)) {
    const point = (dist: number) => at(s, mid + d.thin * dist, w, d.n * dist);
    out.guest.cut.push(rod(point(seat), point(toFace + bore * 2), bore));
    out.guest.cut.push(rod(point(-SKIN), point(seat + SKIN), shank));
    out.host.cut.push(rod(point(SKIN), point(-(len - seat)), pilot));
    out.hardware = [...(out.hardware ?? []), { name: "Pocket screw", length: len }];
  }
  return out;
};

// ---- Knock-down: connector bolt and cross dowel ------------------------------------------------

/**
 * A connector bolt through the host into the guest's end, caught by a cross dowel across the
 * guest; the bolt's head sits in a shallow counterbore on the host's far face.
 */
JOINT_BUILDERS.knockDown = ({ contact: c, units, fitClearance: k }, p) => {
  const s = guestSection(c);
  const out = emptyBuild();
  const [t0, t1] = range(c, "guest", s.thin);
  const mid = (t0 + t1) / 2;
  const inch = units === "in";
  const bolt = num(p.boltDiameter);
  const dowel = num(p.crossDowelDiameter);
  const crossAt = num(p.crossDowelAt);
  const depth = c.host.depth;
  const head = inch ? 0.5 : 13;
  const sink = inch ? 0.0625 : 1.5;
  const needs: HardwareNeed[] = [];
  const length = roundUp(depth + crossAt + dowel / 2, units);
  for (const w of spread(range(c, "guest", s.wide), num(p.count, 1), inch ? 1.5 : 37)) {
    out.host.cut.push(rod(at(s, mid, w, -SKIN), at(s, mid, w, depth + SKIN), bolt / 2 + k));
    out.host.cut.push(rod(at(s, mid, w, depth - sink), at(s, mid, w, depth + SKIN), head / 2));
    out.guest.cut.push(rod(at(s, mid, w, SKIN), at(s, mid, w, -(crossAt + dowel / 2)), bolt / 2));
    out.guest.cut.push(
      rod(at(s, t0 - SKIN, w, -crossAt), at(s, t1 + SKIN, w, -crossAt), dowel / 2),
    );
    needs.push(
      { name: "Connector bolt", diameter: bolt, length },
      { name: "Cross dowel", diameter: dowel, length: t1 - t0 },
    );
  }
  out.hardware = needs;
  return out;
};

// ---- Bed bolts -----------------------------------------------------------------------------------

/**
 * A bed bolt through the post (host) into the rail (guest), its head in a counterbore on the
 * post's far face and its nut in a mortise from the rail's inside face.
 */
JOINT_BUILDERS.bedBolt = ({ contact: c, units, fitClearance: k }, p) => {
  const s = guestSection(c);
  const out = emptyBuild();
  const [t0, t1] = range(c, "guest", s.thin);
  const mid = (t0 + t1) / 2;
  const inch = units === "in";
  const bolt = num(p.boltDiameter);
  const nutAt = num(p.nutAt);
  const depth = c.host.depth;
  const cb = num(p.counterbore);
  const cbDepth = inch ? 0.375 : 10;
  const nut = bolt * 1.75; // a square nut, across its flats
  const nutT = bolt * 0.9;
  const side = faceSide(c, s.thin, p.inside === true);
  const length = roundUp(depth + nutAt + nutT, units);
  const needs: HardwareNeed[] = [];
  for (const w of spread(range(c, "guest", s.wide), num(p.count, 1), inch ? 1.5 : 37)) {
    out.host.cut.push(rod(at(s, mid, w, -SKIN), at(s, mid, w, depth + SKIN), bolt / 2 + k));
    if (cb > 0)
      out.host.cut.push(rod(at(s, mid, w, depth - cbDepth), at(s, mid, w, depth + SKIN), cb / 2));
    out.guest.cut.push(rod(at(s, mid, w, SKIN), at(s, mid, w, -(nutAt + nut / 2)), bolt / 2 + k));
    // The nut's mortise: from the face, to past the bolt.
    const thin: [number, number] =
      side === "lo" ? [t0 - SKIN, mid + nut / 2 + k] : [mid - nut / 2 - k, t1 + SKIN];
    const lo = at(s, thin[0], w - nut / 2 - k, -nutAt - nutT / 2 - k);
    const hi = at(s, thin[1], w + nut / 2 + k, -nutAt + nutT / 2 + k);
    out.guest.cut.push({
      kind: "box",
      min: lo.map((x, i) => Math.min(x, hi[i] ?? x)) as Vec3,
      max: lo.map((x, i) => Math.max(x, hi[i] ?? x)) as Vec3,
    });
    needs.push({ name: "Bed bolt and nut", diameter: bolt, length });
  }
  out.hardware = needs;
  return out;
};

// ---- Cam locks -----------------------------------------------------------------------------------

/**
 * Cam locks: the cam in a bore in the guest's face near its end, its bolt through the guest's
 * end into a hole in the host's face.
 */
JOINT_BUILDERS.camLock = ({ contact: c, units }, p) => {
  const s = guestSection(c);
  const out = emptyBuild();
  const [t0, t1] = range(c, "guest", s.thin);
  const mid = (t0 + t1) / 2;
  const inch = units === "in";
  const cam = num(p.camDiameter);
  const camDepth = Math.min(num(p.camDepth), t1 - t0 - (inch ? 0.0625 : 1.5));
  const camAt = num(p.camAt);
  const bolt = inch ? 0.3125 : 8;
  const screw = inch ? 0.1875 : 5;
  const screwDepth = Math.min(inch ? 0.4375 : 11, c.host.depth * 0.8);
  const side = faceSide(c, s.thin, p.onTop === true);
  const needs: HardwareNeed[] = [];
  for (const w of spread(range(c, "guest", s.wide), num(p.count, 1), inch ? 1.5 : 37)) {
    const [a, b] = side === "lo" ? [t0 - SKIN, t0 + camDepth] : [t1 + SKIN, t1 - camDepth];
    out.guest.cut.push(rod(at(s, a, w, -camAt), at(s, b, w, -camAt), cam / 2));
    out.guest.cut.push(rod(at(s, mid, w, SKIN), at(s, mid, w, -camAt), bolt / 2));
    out.host.cut.push(rod(at(s, mid, w, -SKIN), at(s, mid, w, screwDepth), screw / 2));
    needs.push(
      { name: "Cam lock", diameter: cam },
      { name: "Cam bolt", length: camAt + screwDepth },
    );
  }
  out.hardware = needs;
  return out;
};

/** Starting values for each hardware joint, from the parts [JOIN-02]. */
export function hardwareDefaults(
  type: string,
  c: Contact,
  units: Units,
): Record<string, number | boolean> {
  const s = guestSection(c);
  const inch = units === "in";
  const count = (each: number) => Math.max(1, Math.min(4, Math.floor(s.w / each) + 1));
  switch (type) {
    case "pocketScrew":
      return {
        count: pocketScrewCount(s.w, units),
        screwLength: pocketScrewLength(s.t, units),
        onTop: false,
      };
    case "knockDown":
      return {
        count: count(inch ? 6 : 150),
        boltDiameter: inch ? 0.25 : 6,
        crossDowelDiameter: inch ? 0.375 : 10,
        crossDowelAt: roundDown(Math.max(s.t * 1.5, inch ? 1 : 25), units),
      };
    case "bedBolt":
      return {
        count: 1,
        boltDiameter: inch ? 0.375 : 10,
        nutAt: roundDown(Math.max(s.t * 1.2, inch ? 2 : 50), units),
        counterbore: inch ? 1 : 25,
        inside: false,
      };
    case "camLock":
      return {
        count: count(inch ? 8 : 200) + (s.w > (inch ? 4 : 100) ? 1 : 0),
        camDiameter: inch ? 0.59 : 15,
        camDepth: inch ? 0.5 : 12.5,
        camAt: inch ? 0.94 : 24,
        onTop: false,
      };
  }
  return {};
}
