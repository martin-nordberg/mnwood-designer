/**
 * Joint types (design §7.5). Each type says where it can go [JOIN-01]; later tasks add the rules of
 * thumb, the parameters and the geometry.
 */

import { JOINT_TYPE_LIST, type JointTypeId, type Model, type ParamValue } from "../model/types.ts";
import { eps } from "../model/units.ts";
import type { Contact } from "./contact.ts";
import { lapCorner } from "./more.ts";

export type PlacementCheck = { ok: true } | { ok: false; reason: string };

export interface JointTypeInfo {
  id: JointTypeId;
  label: string;
  category: "wood" | "hardware";
  /** One line for the tool's prompt: what the host and guest are. */
  roles: { host: string; guest: string };
  /** `params`: the family's, as set (a groove centered on its host isn't at the guest's edge). */
  validPlacement(c: Contact, model: Model, params?: Record<string, ParamValue>): PlacementCheck;
}

/** The long and short directions of the contact (a dado or groove runs along the long one). */
export function contactDirs(c: Contact): { long: "u" | "v"; short: "u" | "v" } {
  return c.size.u >= c.size.v ? { long: "u", short: "v" } : { long: "v", short: "u" };
}

/** Whether the contact meets an edge of the host's face across `dir`. */
export function atHostEdge(c: Contact, dir: "u" | "v", tol: number): boolean {
  const lo = dir === "u" ? c.host.u0 : c.host.v0;
  const hi = dir === "u" ? c.host.u1 : c.host.v1;
  const size = dir === "u" ? c.size.u : c.size.v;
  return Math.abs(lo) <= tol || Math.abs(hi - size) <= tol;
}

/** The guest's cross-section lies inside the host's face. */
function guestInsideHost(c: Contact, tol: number): boolean {
  return (
    c.guest.u0 >= c.host.u0 - tol &&
    c.guest.u1 <= c.host.u1 + tol &&
    c.guest.v0 >= c.host.v0 - tol &&
    c.guest.v1 <= c.host.v1 + tol
  );
}

const ok: PlacementCheck = { ok: true };
const no = (reason: string): PlacementCheck => ({ ok: false, reason });
const onEnd = (c: Contact) => c.guestFace[0] === "L";

function channel(kind: "dado" | "groove") {
  return (c: Contact, m: Model, params?: Record<string, ParamValue>): PlacementCheck => {
    const tol = eps(m.settings.units);
    const { long, short } = contactDirs(c);
    const alongGrain = c.hostAxes[long] === 0;
    if (kind === "dado" && alongGrain)
      return no("A dado runs across the host's length; this runs along it (use a groove).");
    if (kind === "groove" && !alongGrain)
      return no("A groove runs along the host's length; this runs across it (use a dado).");
    const centered = params?.centerOnHost;
    const onHostCenter = !!centered && "value" in centered && centered.value === true;
    if (!onHostCenter && atHostEdge(c, short, tol))
      return no(`The ${kind} would be at the host's edge (use a rabbet).`);
    return ok;
  };
}

function dovetailType(id: JointTypeId, label: string, corner = false): JointTypeInfo {
  return {
    id,
    label,
    category: "wood",
    roles: {
      host: "the pins board (a drawer front or box end)",
      guest: "the tails board (a drawer or box side), its end against the host",
    },
    validPlacement(c, m) {
      const tol = eps(m.settings.units);
      if (!onEnd(c))
        return no("Dovetails go on the end of the tails board: its end must meet the host.");
      if (!guestInsideHost(c, tol))
        return no("The tails board's end must lie within the host's face.");
      if (corner && !atCorner(c, tol))
        return no(
          "A mitered joint is at an outside corner: the guest must be flush with the host's end.",
        );
      return ok;
    },
  };
}

/** The guest's thickness reaches an edge of the host's face (an outside corner). */
function atCorner(c: Contact, tol: number): boolean {
  const thin = c.guest.u1 - c.guest.u0 <= c.guest.v1 - c.guest.v0 ? "u" : "v";
  const [g0, g1] = thin === "u" ? [c.guest.u0, c.guest.u1] : [c.guest.v0, c.guest.v1];
  const [h0, h1] = thin === "u" ? [c.host.u0, c.host.u1] : [c.host.v0, c.host.v1];
  return Math.abs(g0 - h0) <= tol || Math.abs(g1 - h1) <= tol;
}

function edgeToEdge(c: Contact, m: Model): PlacementCheck {
  const { long, short } = contactDirs(c);
  if (onEnd(c)) return no("Tongue and groove joins edges: the guest's edge must meet the host.");
  if (c.hostAxes[long] !== 0) return no("Tongue and groove runs along the host's length.");
  if (c.size[short] < (m.settings.units === "in" ? 0.375 : 9))
    return no("The edges are too thin for a tongue and groove.");
  return ok;
}

const endInFace = (what: string) => (c: Contact, m: Model) => {
  if (!onEnd(c)) return no(`${what} goes on the end of a part: its end must meet the host.`);
  if (!guestInsideHost(c, eps(m.settings.units)))
    return no("The guest's end must lie within the host's face.");
  return ok;
};

const MORE_TYPES = {
  miter: {
    id: "miter",
    label: "Miter",
    category: "wood",
    roles: { host: "one side of the corner", guest: "the other side, meeting it at the corner" },
    validPlacement: () => ok, // the miter contact checks the corner
  },
  halfLap: {
    id: "halfLap",
    label: "Lap (half, cross or end)",
    category: "wood",
    roles: {
      host: "the part that gives up its face side",
      guest: "the part crossing it (overlapping it, flush on both faces)",
    },
    validPlacement: () => ok,
  },
  miteredHalfLap: {
    id: "miteredHalfLap",
    label: "Mitered half lap",
    category: "wood",
    roles: {
      host: "the part that keeps the back of the lap",
      guest: "the other part, both ending where they overlap",
    },
    validPlacement(c, m) {
      const r = lapCorner(c, eps(m.settings.units));
      return typeof r === "string" ? no(r) : ok;
    },
  },
  bridle: {
    id: "bridle",
    label: "Bridle",
    category: "wood",
    roles: {
      host: "the slotted part at a corner, or the notched one for a T-bridle",
      guest: "the part whose end meets it",
    },
    validPlacement: endInFace("A bridle"),
  },
  boxJoint: { ...dovetailType("boxJoint", "Box joint"), label: "Box joint" },
  pocketScrew: {
    id: "pocketScrew",
    label: "Pocket screws",
    category: "hardware",
    roles: {
      host: "the part screwed into",
      guest: "the part with the pockets, its end or edge on the host",
    },
    validPlacement(c, m) {
      if (c.guestFace[0] === "T") return no("Pocket screws join an end or edge to the host.");
      if (!guestInsideHost(c, eps(m.settings.units)))
        return no("The guest's end must lie within the host's face.");
      return ok;
    },
  },
  knockDown: {
    id: "knockDown",
    label: "Knock-down fastener",
    category: "hardware",
    roles: {
      host: "the part bolted through",
      guest: "the part with the cross dowel, its end on the host",
    },
    validPlacement: endInFace("A knock-down fastener"),
  },
  bedBolt: {
    id: "bedBolt",
    label: "Bed bolt",
    category: "hardware",
    roles: { host: "the post", guest: "the rail, its end on the post" },
    validPlacement: endInFace("A bed bolt"),
  },
  camLock: {
    id: "camLock",
    label: "Cam lock",
    category: "hardware",
    roles: {
      host: "the side (the bolt's part)",
      guest: "the shelf or rail with the cams, its end on the host",
    },
    validPlacement: endInFace("A cam lock"),
  },
  copeStick: {
    id: "copeStick",
    label: "Cope and stick",
    category: "wood",
    roles: { host: "the stile, sticked along its edge", guest: "the rail, coped on its end" },
    validPlacement(c, m) {
      if (!onEnd(c)) return no("Cope and stick goes on a rail's end: its end must meet the stile.");
      if (c.hostAxes[contactDirs(c).long] !== 0)
        return no("The stile's edge takes the rail: the sticking runs along the stile.");
      if (!guestInsideHost(c, eps(m.settings.units)))
        return no("The rail's end must lie within the stile's edge.");
      return ok;
    },
  },
  tongueGroove: {
    id: "tongueGroove",
    label: "Tongue and groove",
    category: "wood",
    roles: { host: "the grooved board", guest: "the tongued board, edge to edge" },
    validPlacement: edgeToEdge,
  },
  slidingDovetail: {
    id: "slidingDovetail",
    label: "Sliding dovetail",
    category: "wood",
    roles: { host: "the part with the dovetail slot", guest: "the part that slides into it" },
    validPlacement(c, m) {
      if (atHostEdge(c, contactDirs(c).short, eps(m.settings.units)))
        return no("The slot would be at the host's edge.");
      return ok;
    },
  },
  biscuit: {
    id: "biscuit",
    label: "Biscuit",
    category: "wood",
    roles: { host: "one part", guest: "the other part; the biscuits are separate" },
    validPlacement: () => ok,
  },
  lockingRabbet: {
    id: "lockingRabbet",
    label: "Locking rabbet",
    category: "wood",
    roles: {
      host: "the part with the dado (a drawer front)",
      guest: "the part with the tongue (a drawer side)",
    },
    validPlacement: endInFace("A locking rabbet"),
  },
  drawbore: {
    id: "drawbore",
    label: "Drawbored tenon",
    category: "wood",
    roles: {
      host: "the part with the mortise (a leg or post)",
      guest: "the part with the tenon (a rail)",
    },
    validPlacement: endInFace("A tenon"),
  },
  tuskTenon: {
    id: "tuskTenon",
    label: "Tusk tenon",
    category: "wood",
    roles: {
      host: "the part the tenon passes through (a post or side)",
      guest: "the part with the tenon (a stretcher or shelf)",
    },
    validPlacement: endInFace("A tenon"),
  },
} satisfies Partial<Record<JointTypeId, JointTypeInfo>>;

export const JOINT_TYPES: Record<JointTypeId, JointTypeInfo> = {
  ...MORE_TYPES,
  butt: {
    id: "butt",
    label: "Butt",
    category: "wood",
    roles: { host: "the part being butted against", guest: "the part that butts into it" },
    validPlacement: () => ok,
  },
  dowel: {
    id: "dowel",
    label: "Dowel",
    category: "wood",
    roles: { host: "the part with the face", guest: "the part whose end or edge meets it" },
    validPlacement: () => ok,
  },
  mortiseTenon: {
    id: "mortiseTenon",
    label: "Mortise and tenon",
    category: "wood",
    roles: {
      host: "the part with the mortise (a leg or stile)",
      guest: "the part with the tenon (a rail or apron)",
    },
    validPlacement(c, m) {
      if (!onEnd(c)) return no("A tenon goes on the end of a part: its end must meet the host.");
      if (!guestInsideHost(c, eps(m.settings.units)))
        return no("The tenoned part's end must lie within the host's face.");
      return ok;
    },
  },
  throughMortiseTenon: {
    id: "throughMortiseTenon",
    label: "Through tenon",
    category: "wood",
    roles: {
      host: "the part the tenon passes through (a leg or post)",
      guest: "the part with the tenon (a rail or stretcher)",
    },
    validPlacement(c, m) {
      if (!onEnd(c)) return no("A tenon goes on the end of a part: its end must meet the host.");
      if (!guestInsideHost(c, eps(m.settings.units)))
        return no("The tenoned part's end must lie within the host's face.");
      return ok;
    },
  },
  looseTenon: {
    id: "looseTenon",
    label: "Loose tenon",
    category: "wood",
    roles: {
      host: "one part (mortised)",
      guest: "the other part (also mortised); the tenon is a separate piece",
    },
    validPlacement: () => ok,
  },
  throughDovetail: dovetailType("throughDovetail", "Through dovetail"),
  halfBlindDovetail: dovetailType("halfBlindDovetail", "Half-blind dovetail"),
  secretMiteredDovetail: dovetailType("secretMiteredDovetail", "Secret mitered dovetail", true),
  splinedMiter: {
    ...dovetailType("splinedMiter", "Splined miter", true),
    roles: {
      host: "one side of the corner",
      guest: "the other side, its end against the first",
    },
  },
  dado: {
    id: "dado",
    label: "Dado",
    category: "wood",
    roles: {
      host: "the part with the dado (a case side)",
      guest: "the part that sits in it (a shelf)",
    },
    validPlacement: channel("dado"),
  },
  groove: {
    id: "groove",
    label: "Groove",
    category: "wood",
    roles: {
      host: "the part with the groove (a rail or side)",
      guest: "the part that sits in it (a panel or bottom)",
    },
    validPlacement: channel("groove"),
  },
  rabbet: {
    id: "rabbet",
    label: "Rabbet",
    category: "wood",
    roles: { host: "the part with the rabbet", guest: "the part that sits in it (a back or top)" },
    validPlacement(c, m) {
      const tol = eps(m.settings.units);
      if (!atHostEdge(c, contactDirs(c).short, tol) && !atHostEdge(c, contactDirs(c).long, tol))
        return no(
          "A rabbet is at the host's edge: the part must be flush with an edge of the host.",
        );
      return ok;
    },
  },
};

export const JOINT_TYPE_IDS: JointTypeId[] = [...JOINT_TYPE_LIST];
