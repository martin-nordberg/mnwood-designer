/**
 * Generic hardware (design §5.2) [HW-01, HW-04]: simple solids with a few properties, in the
 * order the requirements list them. Sizes are given in millimetres (inch sizes converted
 * exactly) with a label for each unit system. Each item builds itself from boxes and rods in its
 * own frame, L × W × T from the origin.
 */

import type { SolidSpec } from "../geometry/evaluate.ts";
import type { MaterialRef, Units, Vec3 } from "../model/types.ts";

export type HardwareCategory =
  "hinge" | "pull" | "slide" | "screw" | "tabletop" | "shelfPin" | "caster";

export const CATEGORY_NAMES: Record<HardwareCategory, string> = {
  hinge: "Hinges",
  pull: "Pulls and knobs",
  slide: "Drawer slides",
  screw: "Screws",
  tabletop: "Tabletop fasteners",
  shelfPin: "Shelf pins",
  caster: "Casters",
};

export interface HardwareSize {
  id: string;
  label: Record<Units, string>;
  /** L × W × T in millimetres. */
  dims: Vec3;
}

export interface HardwareItem {
  id: string;
  name: string;
  category: HardwareCategory;
  /** Steel, brass…; "wood" takes the model's default wood (a tabletop button). */
  material: "steel" | "brass" | "aluminum" | "wood";
  sizes: HardwareSize[];
  /**
   * How much of the modeled solid is metal, for its weight [MAT-11]: a slide is drawn as a solid
   * box but is folded sheet steel. Default 1.
   */
  fill?: number;
  /** Side clearance the item needs, per side, in millimetres (drawer slides) [HW-04]. */
  sideClearance?: number;
  /** How it's built, in its frame (L × W × T from the origin, in model units). */
  solids: (l: number, w: number, t: number) => SolidSpec[];
}

const IN = 25.4;
const box = (min: Vec3, max: Vec3): SolidSpec => ({ kind: "box", min, max });
const rod = (from: Vec3, to: Vec3, radius: number): SolidSpec => ({
  kind: "rod",
  from,
  to,
  radius,
});
const inch = (label: string, l: number, w: number, t: number, id = label): HardwareSize => ({
  id,
  label: { in: label, mm: `${Math.round(l * IN)} mm` },
  dims: [l * IN, w * IN, t * IN],
});
const metric = (label: string, l: number, w: number, t: number, inLabel: string): HardwareSize => ({
  id: label,
  label: { in: inLabel, mm: label },
  dims: [l, w, t],
});

export const HARDWARE: readonly HardwareItem[] = [
  // ---- Hinges ----------------------------------------------------------------------------------
  {
    id: "butt-hinge",
    name: "Butt hinge",
    category: "hinge",
    material: "brass",
    sizes: [
      inch("1 1/2″ × 1 1/4″", 1.5, 1.25, 0.19, "1.5"),
      inch("2″ × 1 3/8″", 2, 1.375, 0.19, "2"),
      inch("2 1/2″ × 1 1/2″", 2.5, 1.5, 0.22, "2.5"),
      inch("3″ × 2″", 3, 2, 0.25, "3"),
    ],
    // Open flat: two leaves either side of the knuckle.
    solids: (l, w, t) => [
      box([0, 0, 0], [l, w / 2 - t / 2, t * 0.35]),
      box([0, w / 2 + t / 2, 0], [l, w, t * 0.35]),
      rod([0, w / 2, t / 2], [l, w / 2, t / 2], t / 2),
    ],
  },
  {
    id: "euro-hinge",
    name: "Concealed (Euro) hinge",
    category: "hinge",
    material: "steel",
    sizes: [
      metric("Full overlay", 95, 45, 14, "Full overlay"),
      metric("Half overlay", 95, 45, 14, "Half overlay"),
      metric("Inset", 95, 45, 14, "Inset"),
    ],
    // The 35 mm cup, its arm, and the mounting plate.
    solids: (l, w, t) => {
      const r = Math.min(w, l) * (17.5 / 45);
      const cup = t * (12 / 14);
      return [
        rod([r, w / 2, 0], [r, w / 2, cup], r),
        box([r, w / 2 - w * 0.22, cup - t * 0.15], [l * 0.8, w / 2 + w * 0.22, t]),
        box([l * 0.8, w / 2 - w * 0.3, 0], [l, w / 2 + w * 0.3, t]),
      ];
    },
  },
  {
    id: "knife-hinge",
    name: "Knife hinge",
    category: "hinge",
    material: "brass",
    sizes: [inch("Straight, 1 7/8″", 1.875, 0.5, 0.125, "straight")],
    solids: (l, w, t) => [
      box([0, 0, 0], [l / 2 + w / 2, w, t / 2]),
      box([l / 2 - w / 2, 0, t / 2], [l, w, t]),
    ],
  },
  // ---- Pulls and knobs -------------------------------------------------------------------------
  {
    id: "bar-pull",
    name: "Bar pull",
    category: "pull",
    material: "steel",
    sizes: [
      metric("96 mm centers", 116, 12, 32, "3 3/4″ (96 mm) centers"),
      metric("128 mm centers", 148, 12, 32, "5″ (128 mm) centers"),
      metric("160 mm centers", 180, 12, 34, "6 5/16″ (160 mm) centers"),
      metric("76 mm centers", 96, 12, 30, "3″ centers"),
    ],
    solids: (l, w, t) => {
      const r = w / 2;
      const end = r * 1.7;
      return [
        rod([end, w / 2, 0], [end, w / 2, t - r], r * 0.75),
        rod([l - end, w / 2, 0], [l - end, w / 2, t - r], r * 0.75),
        rod([0, w / 2, t - r], [l, w / 2, t - r], r),
      ];
    },
  },
  {
    id: "knob",
    name: "Knob",
    category: "pull",
    material: "brass",
    sizes: [
      inch("1″", 1, 1, 1, "1"),
      inch("1 1/4″", 1.25, 1.25, 1.1, "1.25"),
      inch("1 1/2″", 1.5, 1.5, 1.2, "1.5"),
    ],
    solids: (l, w, t) => [
      rod([l / 2, w / 2, 0], [l / 2, w / 2, t * 0.6], Math.min(l, w) * 0.18),
      rod([l / 2, w / 2, t * 0.55], [l / 2, w / 2, t], Math.min(l, w) / 2),
    ],
  },
  // ---- Drawer slides ---------------------------------------------------------------------------
  {
    id: "side-slide",
    name: "Side-mount slide",
    category: "slide",
    material: "steel",
    fill: 0.25,
    sideClearance: 12.7,
    sizes: [12, 14, 16, 18, 20, 22].map((n) => ({
      id: String(n),
      label: { in: `${n}″`, mm: `${Math.round((n * IN) / 50) * 50} mm` },
      dims: [n * IN, 12.7, 45] as Vec3,
    })),
    solids: (l, w, t) => [box([0, 0, 0], [l, w, t])],
  },
  {
    id: "undermount-slide",
    name: "Undermount slide",
    category: "slide",
    material: "steel",
    fill: 0.25,
    sideClearance: 5,
    sizes: [12, 15, 18, 21].map((n) => ({
      id: String(n),
      label: { in: `${n}″`, mm: `${Math.round(n * IN * 0.1) * 10} mm` },
      dims: [n * IN, 40, 13] as Vec3,
    })),
    solids: (l, w, t) => [box([0, 0, 0], [l, w, t])],
  },
  // ---- Screws ----------------------------------------------------------------------------------
  {
    id: "wood-screw",
    name: "Wood screw",
    category: "screw",
    material: "steel",
    sizes: [
      metric("4 × 25", 25, 8, 8, "#8 × 1″"),
      metric("4 × 30", 31.75, 8, 8, "#8 × 1 1/4″"),
      metric("4 × 40", 38.1, 8, 8, "#8 × 1 1/2″"),
      metric("4 × 50", 50.8, 8, 8, "#8 × 2″"),
      metric("5 × 60", 63.5, 9.5, 9.5, "#10 × 2 1/2″"),
    ],
    // Along L: the head, then the shank.
    solids: (l, w, t) => [
      rod([0, w / 2, t / 2], [l * 0.08, w / 2, t / 2], w / 2),
      rod([l * 0.08, w / 2, t / 2], [l, w / 2, t / 2], w / 4),
    ],
  },
  // ---- Tabletop fasteners ----------------------------------------------------------------------
  {
    id: "figure-8",
    name: "Figure-8 fastener",
    category: "tabletop",
    material: "steel",
    sizes: [metric("Standard", 40, 19, 3, "Standard")],
    solids: (l, w, t) => [
      rod([w / 2, w / 2, 0], [w / 2, w / 2, t], w / 2),
      rod([l - w / 2, w / 2, 0], [l - w / 2, w / 2, t], w / 2),
      box([w / 2, w * 0.25, 0], [l - w / 2, w * 0.75, t]),
    ],
  },
  {
    id: "z-clip",
    name: "Z-clip",
    category: "tabletop",
    material: "steel",
    sizes: [metric("Standard", 38, 22, 10, "Standard")],
    solids: (l, w, t) => {
      const s = t * 0.18;
      return [
        box([0, 0, t - s], [l * 0.45, w, t]),
        box([l * 0.45 - s, 0, 0], [l * 0.45, w, t]),
        box([l * 0.45 - s, 0, 0], [l, w, s]),
      ];
    },
  },
  {
    id: "tabletop-button",
    name: "Tabletop button",
    category: "tabletop",
    material: "wood",
    sizes: [inch("1 1/2″ × 1″", 1.5, 1, 0.875, "standard")],
    // A block with a tongue for the apron's groove [HW-05].
    solids: (l, w, t) => [
      box([0, 0, 0], [l * 0.7, w, t]),
      box([l * 0.7, 0, t * 0.55], [l, w, t * 0.85]),
    ],
  },
  // ---- Shelf pins ------------------------------------------------------------------------------
  {
    id: "shelf-pin",
    name: "Shelf pin",
    category: "shelfPin",
    material: "brass",
    sizes: [inch("1/4″", 0.625, 0.375, 0.375, "1/4"), metric("5 mm", 16, 9, 9, "5 mm")],
    // The pin, along L, then its collar.
    solids: (l, w, t) => [
      rod([0, w / 2, t / 2], [l * 0.55, w / 2, t / 2], w * 0.33),
      box([l * 0.55, 0, 0], [l, w, t]),
    ],
  },
  // ---- Casters ---------------------------------------------------------------------------------
  {
    id: "caster",
    name: "Plate caster",
    category: "caster",
    material: "steel",
    sizes: [
      inch("2″", 2.5, 2.5, 2.6, "2"),
      inch("3″", 3.25, 3.25, 3.75, "3"),
      inch("4″", 4, 4, 5, "4"),
    ],
    // The plate on top, the wheel under it (axle along W).
    solids: (l, w, t) => {
      const r = Math.min(l, t) * 0.4;
      return [
        box([0, 0, t * 0.92], [l, w, t]),
        box([l / 2 - r * 0.9, w * 0.25, r], [l / 2 + r * 0.9, w * 0.75, t * 0.92]),
        rod([l / 2, w * 0.3, r], [l / 2, w * 0.7, r], r),
      ];
    },
  },
];

const byId = new Map(HARDWARE.map((h) => [h.id, h]));
export const hardwareItem = (id: string) => byId.get(id);
export const hardwareSize = (item: HardwareItem, size: string) =>
  item.sizes.find((s) => s.id === size);

/** An item's size in model units. */
export function hardwareDims(_item: HardwareItem, size: HardwareSize, units: Units): Vec3 {
  const f = units === "in" ? 1 / IN : 1;
  return size.dims.map((v) => Math.round(v * f * 1e6) / 1e6) as Vec3;
}

/** "Bar pull, 128 mm centers" (the label for the model's units). */
export function hardwareLabel(itemId: string, sizeId: string, units: Units): string {
  const item = hardwareItem(itemId);
  const size = item && hardwareSize(item, sizeId);
  if (!item) return itemId;
  return size ? `${item.name}, ${size.label[units]}` : item.name;
}

/** The material a new item gets. */
export function hardwareMaterial(item: HardwareItem, wood: MaterialRef): MaterialRef {
  return item.material === "wood" ? { ...wood } : { kind: "nonwood", id: item.material };
}

/** The solids of a hardware part, scaled to its L × W × T. */
export function hardwareSolids(itemId: string, l: number, w: number, t: number): SolidSpec[] {
  const item = hardwareItem(itemId);
  return item ? item.solids(l, w, t) : [box([0, 0, 0], [l, w, t])];
}
