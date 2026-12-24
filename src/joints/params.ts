/**
 * Joint parameters [JOIN-02, JOIN-03, JOIN-08, PROP-03]. Each type lists its parameters; a value
 * left on auto comes from the rules of thumb, recomputed from the parts every evaluation, so a
 * tenon stays a third of the stock when the stock changes. Defaults snap to tool sizes; a pinned
 * value that isn't a tool size is kept and marked "no matching tool".
 */

import {
  looseTenonPresets,
  nearestTool,
  type ToolCategory,
  toolAtMost,
  toolSizes,
  toolsFor,
} from "../data/index.ts";
import type { JointFamily, JointTypeId, ParamValue, Units } from "../model/types.ts";
import type { Contact } from "./contact.ts";
import { dovetailDefaults } from "./dovetail.ts";
import { hardwareDefaults } from "./hardware.ts";
import { splinedMiterDefaults } from "./miter.ts";
import { biscuitDefaults, boxJointDefaults, lapDefaults } from "./more.ts";
import { contactDirs } from "./registry.ts";

export type ParamKind = "length" | "count" | "bool";

export interface ParamSpec {
  key: string;
  label: string;
  kind: ParamKind;
  /** Snapped to these tool sizes [JOIN-08]. */
  tool?: ToolCategory;
  /** Shown only when this boolean parameter is on. */
  when?: string;
  /** Shown only when this boolean parameter is off. */
  unless?: string;
}

export const JOINT_PARAMS: Record<JointTypeId, ParamSpec[]> = {
  butt: [],
  dowel: [
    { key: "diameter", label: "Dowel diameter", kind: "length", tool: "dowels" },
    { key: "count", label: "Dowels", kind: "count" },
    { key: "length", label: "Dowel length", kind: "length" },
  ],
  mortiseTenon: [
    { key: "thickness", label: "Tenon thickness", kind: "length", tool: "mortiseChisels" },
    { key: "width", label: "Tenon width", kind: "length" },
    { key: "length", label: "Tenon length", kind: "length" },
    { key: "offset", label: "Offset from center", kind: "length" },
    { key: "haunch", label: "Haunch", kind: "bool" },
    { key: "haunchDepth", label: "Haunch depth", kind: "length", when: "haunch" },
  ],
  throughMortiseTenon: [
    { key: "thickness", label: "Tenon thickness", kind: "length", tool: "mortiseChisels" },
    { key: "width", label: "Tenon width", kind: "length" },
    { key: "offset", label: "Offset from center", kind: "length" },
    { key: "proud", label: "Stands proud by", kind: "length" },
    { key: "chamfer", label: "End chamfer", kind: "length" },
    { key: "wedges", label: "Wedged", kind: "bool" },
    { key: "wedgeCount", label: "Wedges", kind: "count", when: "wedges" },
    { key: "flare", label: "Mortise flare (each end)", kind: "length", when: "wedges" },
  ],
  looseTenon: [
    { key: "thickness", label: "Tenon thickness", kind: "length", tool: "looseTenonThickness" },
    { key: "width", label: "Tenon width", kind: "length" },
    { key: "length", label: "Tenon length", kind: "length", tool: "looseTenonLength" },
    { key: "count", label: "Tenons", kind: "count" },
  ],
  throughDovetail: [
    { key: "count", label: "Tails", kind: "count" },
    { key: "slope", label: "Slope (1 in …)", kind: "count" },
    { key: "halfPin", label: "Half pins", kind: "length" },
    { key: "pin", label: "Pins", kind: "length", tool: "chisels" },
  ],
  halfBlindDovetail: [
    { key: "count", label: "Tails", kind: "count" },
    { key: "slope", label: "Slope (1 in …)", kind: "count" },
    { key: "halfPin", label: "Half pins", kind: "length" },
    { key: "pin", label: "Pins", kind: "length", tool: "chisels" },
    { key: "lap", label: "Lap", kind: "length" },
  ],
  secretMiteredDovetail: [
    { key: "count", label: "Tails", kind: "count" },
    { key: "slope", label: "Slope (1 in …)", kind: "count" },
    { key: "halfPin", label: "Half pins", kind: "length" },
    { key: "pin", label: "Pins", kind: "length", tool: "chisels" },
    { key: "lap", label: "Lap", kind: "length" },
  ],
  splinedMiter: [
    { key: "keys", label: "Keys instead of a spline", kind: "bool" },
    { key: "thickness", label: "Spline thickness", kind: "length", unless: "keys" },
    { key: "depth", label: "Slot depth (each side)", kind: "length", unless: "keys" },
    { key: "thickness", label: "Key thickness", kind: "length", when: "keys" },
    { key: "keyCount", label: "Keys", kind: "count", when: "keys" },
    { key: "keyDepth", label: "Key depth", kind: "length", when: "keys" },
  ],
  dado: [
    { key: "width", label: "Width", kind: "length", tool: "dadoWidths" },
    { key: "depth", label: "Depth", kind: "length" },
    { key: "stopped", label: "Stopped", kind: "bool" },
    { key: "stop", label: "Stop short by", kind: "length", when: "stopped" },
  ],
  groove: [
    { key: "width", label: "Width", kind: "length", tool: "straightBits" },
    { key: "depth", label: "Depth", kind: "length" },
    { key: "gap", label: "Gap at the bottom (panel movement)", kind: "length" },
    { key: "centerOnHost", label: "Centered on the host", kind: "bool" },
  ],
  rabbet: [
    { key: "width", label: "Width", kind: "length" },
    { key: "depth", label: "Depth", kind: "length" },
  ],
  miter: [],
  halfLap: [{ key: "depth", label: "Depth into the host", kind: "length" }],
  miteredHalfLap: [{ key: "depth", label: "Depth into the host", kind: "length" }],
  bridle: [
    { key: "thickness", label: "Tenon thickness", kind: "length", tool: "mortiseChisels" },
    { key: "offset", label: "Offset from center", kind: "length" },
  ],
  boxJoint: [
    { key: "count", label: "Fingers", kind: "count" },
    { key: "width", label: "Finger width", kind: "length" },
  ],
  copeStick: [
    { key: "profile", label: "Sticking profile", kind: "length" },
    { key: "chamfered", label: "Chamfer, not ovolo", kind: "bool" },
    { key: "grooveWidth", label: "Groove width", kind: "length", tool: "straightBits" },
    { key: "grooveDepth", label: "Groove depth (stub tenon)", kind: "length" },
    { key: "back", label: "Sticked on the back", kind: "bool" },
  ],
  pocketScrew: [
    { key: "count", label: "Screws", kind: "count" },
    { key: "screwLength", label: "Screw length", kind: "length" },
    { key: "onTop", label: "Pockets on the T+ face", kind: "bool" },
  ],
  knockDown: [
    { key: "count", label: "Bolts", kind: "count" },
    { key: "boltDiameter", label: "Bolt diameter", kind: "length" },
    { key: "crossDowelDiameter", label: "Cross dowel diameter", kind: "length" },
    { key: "crossDowelAt", label: "Cross dowel from the end", kind: "length" },
  ],
  bedBolt: [
    { key: "count", label: "Bolts", kind: "count" },
    { key: "boltDiameter", label: "Bolt diameter", kind: "length" },
    { key: "nutAt", label: "Nut from the end", kind: "length" },
    { key: "counterbore", label: "Counterbore diameter", kind: "length" },
    { key: "inside", label: "Nut mortise from the T+ face", kind: "bool" },
  ],
  camLock: [
    { key: "count", label: "Cams", kind: "count" },
    { key: "camDiameter", label: "Cam diameter", kind: "length" },
    { key: "camDepth", label: "Cam depth", kind: "length" },
    { key: "camAt", label: "Cam from the end", kind: "length" },
    { key: "onTop", label: "Cams on the T+ face", kind: "bool" },
  ],
  tongueGroove: [
    { key: "thickness", label: "Tongue thickness", kind: "length", tool: "straightBits" },
    { key: "depth", label: "Tongue length", kind: "length" },
    { key: "offset", label: "Offset from center", kind: "length" },
  ],
  slidingDovetail: [
    { key: "width", label: "Width at the face", kind: "length" },
    { key: "depth", label: "Depth", kind: "length" },
    { key: "slope", label: "Slope (1 in …)", kind: "count" },
    { key: "tapered", label: "Tapered", kind: "bool" },
    { key: "taper", label: "Narrower at the front by", kind: "length", when: "tapered" },
    { key: "stopped", label: "Stopped", kind: "bool" },
    { key: "stop", label: "Stop short by", kind: "length", when: "stopped" },
  ],
  biscuit: [
    { key: "size", label: "Biscuit (#0, #10 or #20)", kind: "count" },
    { key: "count", label: "Biscuits", kind: "count" },
  ],
  lockingRabbet: [
    { key: "tongue", label: "Tongue thickness", kind: "length" },
    { key: "depth", label: "Dado depth", kind: "length" },
  ],
  drawbore: [
    { key: "thickness", label: "Tenon thickness", kind: "length", tool: "mortiseChisels" },
    { key: "width", label: "Tenon width", kind: "length" },
    { key: "length", label: "Tenon length", kind: "length" },
    { key: "offset", label: "Offset from center", kind: "length" },
    { key: "pegDiameter", label: "Peg diameter", kind: "length", tool: "dowels" },
    { key: "pegs", label: "Pegs", kind: "count" },
    { key: "pegInset", label: "Peg in from the face", kind: "length" },
    { key: "drawOffset", label: "Drawbore offset", kind: "length" },
  ],
  tuskTenon: [
    { key: "thickness", label: "Tenon thickness", kind: "length", tool: "mortiseChisels" },
    { key: "width", label: "Tenon width", kind: "length" },
    { key: "offset", label: "Offset from center", kind: "length" },
    { key: "proud", label: "Stands proud by", kind: "length" },
    { key: "keyWidth", label: "Key width", kind: "length" },
    { key: "keyThickness", label: "Key thickness", kind: "length" },
    { key: "keySlope", label: "Key slope (1 in …)", kind: "count" },
  ],
};

export type ParamValues = Record<string, number | boolean>;

export interface JointCtx {
  contact: Contact;
  units: Units;
  fitClearance: number;
}

/** Joint-scale rounding: down to 1/16″ or 1 mm. */
export const roundDown = (v: number, units: Units) => {
  const q = units === "in" ? 1 / 16 : 1;
  return Math.max(q, Math.floor(v / q + 1e-9) * q);
};

/** The guest's cross-section: its thin and wide extents (along the frame's u or v). */
export function guestSection(c: Contact): {
  thin: "u" | "v";
  wide: "u" | "v";
  t: number;
  w: number;
} {
  const gu = c.guest.u1 - c.guest.u0;
  const gv = c.guest.v1 - c.guest.v0;
  return gu <= gv ? { thin: "u", wide: "v", t: gu, w: gv } : { thin: "v", wide: "u", t: gv, w: gu };
}

const snapTool = (tool: ToolCategory, v: number, units: Units) => toolAtMost(tool, v, units) ?? v;

/** The rules of thumb, from the two parts [JOIN-02]. */
export function defaults(type: JointTypeId, ctx: JointCtx): ParamValues {
  const { contact: c, units } = ctx;
  const inch = units === "in";
  const host = c.host.depth;
  switch (type) {
    case "butt":
      return {};
    case "dowel": {
      const s = guestSection(c);
      const diameter = snapTool("dowels", s.t / 2, units);
      const lengths =
        toolsFor("dowels", units).find((d) => Math.abs(d.diameter - diameter) < 1e-9)?.lengths ??
        [];
      // Into each part about two-thirds of the host's depth at most.
      const fit = Math.min(host * (2 / 3), c.guest.depth / 2) * 2;
      const length = lengths.filter((l) => l <= fit + 1e-9).at(-1) ?? roundDown(fit, units);
      const spacing = inch ? 3 : 75;
      const count = Math.max(s.w >= diameter * 6 ? 2 : 1, Math.round(s.w / spacing));
      return { diameter, count, length };
    }
    case "mortiseTenon": {
      const s = guestSection(c);
      const thickness = snapTool("mortiseChisels", s.t / 3, units);
      const shoulder = inch ? 0.375 : 10;
      const width = Math.max(thickness, s.w - 2 * shoulder);
      const length = roundDown(Math.min(host * (2 / 3), thickness * 5), units);
      return {
        thickness,
        width,
        length,
        offset: 0,
        haunch: false,
        haunchDepth: roundDown(length / 3, units),
      };
    }
    case "throughMortiseTenon": {
      const s = guestSection(c);
      const thickness = snapTool("mortiseChisels", s.t / 3, units);
      const shoulder = inch ? 0.375 : 10;
      const width = Math.max(thickness, s.w - 2 * shoulder);
      const proud = inch ? 0.125 : 3;
      return {
        thickness,
        width,
        offset: 0,
        proud,
        chamfer: roundDown(proud / 2, units),
        wedges: false,
        wedgeCount: width >= (inch ? 2.5 : 60) ? 2 : 1,
        flare: inch ? 0.0625 : 1.5,
      };
    }
    case "looseTenon": {
      const s = guestSection(c);
      const thickness =
        toolAtMost("looseTenonThickness", s.t / 3, units) ??
        toolSizes("looseTenonThickness", units)[0] ??
        s.t / 3;
      const presets = looseTenonPresets(thickness, units);
      // Each half goes about two-thirds of the way into the host at most.
      const fit = 2 * Math.min(host * (2 / 3), c.guest.depth * (2 / 3));
      const preset = presets.filter((p) => p.length <= fit + 1e-9).at(-1) ?? presets[0];
      const width = Math.min(preset?.width ?? thickness * 2.5, s.w);
      const length = preset && preset.length <= fit + 1e-9 ? preset.length : roundDown(fit, units);
      const count = s.w >= width * 3 + (inch ? 1 : 25) ? 2 : 1;
      return { thickness, width, length, count };
    }
    case "throughDovetail":
      return dovetailDefaults(c, units, false);
    case "halfBlindDovetail":
    case "secretMiteredDovetail":
      return dovetailDefaults(c, units, true);
    case "splinedMiter":
      return splinedMiterDefaults(c, units);
    case "dado": {
      const width = nearestTool("dadoWidths", c.size[contactDirs(c).short], units).size;
      return { width, depth: roundDown(host / 3, units), stopped: false, stop: inch ? 0.375 : 10 };
    }
    case "groove": {
      const width = nearestTool("straightBits", c.size[contactDirs(c).short], units).size;
      return {
        width,
        depth: roundDown(Math.min(host / 3, inch ? 0.375 : 10), units),
        gap: 0,
        centerOnHost: false,
      };
    }
    case "rabbet": {
      const width = c.size[contactDirs(c).short];
      return { width, depth: roundDown(host / 2, units) };
    }
    case "miter":
      return {};
    case "halfLap":
    case "miteredHalfLap":
      return lapDefaults(c);
    case "bridle":
      return { thickness: snapTool("mortiseChisels", guestSection(c).t / 3, units), offset: 0 };
    case "boxJoint":
      return boxJointDefaults(c, units);
    case "copeStick": {
      const s = guestSection(c);
      const grooveWidth = snapTool("straightBits", s.t / 3, units);
      return {
        profile: roundDown((s.t - grooveWidth) / 2, units),
        chamfered: false,
        grooveWidth,
        grooveDepth: roundDown(Math.min(host / 2, inch ? 0.375 : 10), units),
        back: false,
      };
    }
    case "tongueGroove": {
      const s = guestSection(c);
      return {
        thickness: snapTool("straightBits", s.t / 3, units),
        depth: roundDown(Math.min(host / 2, inch ? 0.375 : 10), units),
        offset: 0,
      };
    }
    case "slidingDovetail": {
      const width = inch ? 0.5 : 12;
      return {
        width: Math.min(width, roundDown(c.size[contactDirs(c).short] * 0.6, units)),
        depth: roundDown(Math.min(host / 3, inch ? 0.375 : 10), units),
        slope: 4,
        tapered: false,
        taper: inch ? 0.125 : 3,
        stopped: false,
        stop: inch ? 0.375 : 10,
      };
    }
    case "biscuit":
      return biscuitDefaults(c, units);
    case "lockingRabbet": {
      const s = guestSection(c);
      return { tongue: roundDown(s.t / 2, units), depth: roundDown(host / 2, units) };
    }
    case "drawbore": {
      const mt = defaults("mortiseTenon", ctx);
      const t = mt.thickness as number;
      const pegDiameter = snapTool("dowels", Math.max(t * 0.75, inch ? 0.25 : 6), units);
      return {
        thickness: t,
        width: mt.width as number,
        length: mt.length as number,
        offset: 0,
        pegDiameter,
        pegs: (mt.width as number) >= (inch ? 3 : 75) ? 2 : 1,
        pegInset: roundDown(
          Math.max(pegDiameter * 1.5, Math.min(host / 3, inch ? 0.5 : 12)),
          units,
        ),
        drawOffset: inch ? 0.0625 : 1.5,
      };
    }
    case "tuskTenon": {
      const tt = defaults("throughMortiseTenon", ctx);
      const t = tt.thickness as number;
      const keyThickness = roundDown(Math.max(t * 0.6, inch ? 0.375 : 10), units);
      return {
        thickness: t,
        width: tt.width as number,
        offset: 0,
        proud: roundDown(keyThickness + Math.max(keyThickness * 1.5, inch ? 1 : 25), units),
        keyWidth: roundDown(Math.max((tt.width as number) / 3, inch ? 0.5 : 12), units),
        keyThickness,
        keySlope: 8,
      };
    }
    case "pocketScrew":
    case "knockDown":
    case "bedBolt":
    case "camLock":
      return hardwareDefaults(type, c, units);
  }
}

export interface Resolved {
  values: ParamValues;
  /** Keys whose value isn't a tool size [JOIN-08]. */
  unmatched: string[];
  auto: Record<string, boolean>;
}

/** The values the joint is built with: pinned ones as typed, the rest from the rules. */
export function resolveParams(
  type: JointTypeId,
  params: JointFamily["params"],
  ctx: JointCtx,
): Resolved {
  const d = defaults(type, ctx);
  const values: ParamValues = {};
  const unmatched: string[] = [];
  const auto: Record<string, boolean> = {};
  for (const spec of JOINT_PARAMS[type]) {
    const p: ParamValue = params[spec.key] ?? { auto: true };
    const isAuto = "auto" in p;
    auto[spec.key] = isAuto;
    const v = isAuto ? d[spec.key] : p.value;
    if (typeof v === "number" || typeof v === "boolean") values[spec.key] = v;
    else if (d[spec.key] !== undefined) values[spec.key] = d[spec.key] as number | boolean;
    const n = values[spec.key];
    if (spec.tool && typeof n === "number" && !nearestTool(spec.tool, n, ctx.units).matched)
      unmatched.push(spec.key);
  }
  return { values, unmatched, auto };
}

/** Convert a joint's parameters between units: lengths scale by `f`; counts and switches don't. */
export function scaleParamLengths(
  type: JointTypeId,
  params: Record<string, ParamValue>,
  f: number,
): Record<string, ParamValue> {
  const lengths = new Set(JOINT_PARAMS[type].filter((s) => s.kind === "length").map((s) => s.key));
  const out: Record<string, ParamValue> = {};
  for (const [k, v] of Object.entries(params))
    out[k] =
      f !== 1 && "value" in v && typeof v.value === "number" && lengths.has(k)
        ? { value: v.value * f }
        : structuredClone(v);
  return out;
}
