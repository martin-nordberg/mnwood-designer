/**
 * Phase 0 geometry spike (plan task 0.5): one table-leg corner that exercises the worst cases.
 *
 * - A 1-3/4″ leg, tapered on its two inside faces below the aprons [SHAPE-03], with a roundover
 *   on its outside corner that stops below the aprons [SHAPE-01, SHAPE-08].
 * - Two 3/4″ aprons whose outside faces are flush with the leg's outside faces (coplanar faces),
 *   each with a haunched tenon [JOIN-T03]. The tenons are long enough to collide inside the leg,
 *   so they are mitered apart with a 1/32″ gap [JOIN-10].
 * - Every primitive is tagged, to prove triangle provenance survives the booleans.
 *
 * Units are inches. Leg outside faces are x = 0 and y = 0; Z is up.
 */

import type { Kernel, MeshData, Polygon2D, Solid, Vec3 } from "../kernel/interface.ts";

export const TAG = {
  legBlank: 1,
  mortiseA: 2,
  mortiseB: 3,
  roundoverCutter: 4,
  apronABlank: 10,
  tenonA: 11,
  apronBBlank: 20,
  tenonB: 21,
} as const;

export const DIMS = {
  leg: 1.75,
  legHeight: 28,
  apronThickness: 0.75,
  apronWidth: 4.5,
  apronLength: 12,
  tenonThickness: 0.25, // 1/3 of the apron thickness
  tenonLength: 1.375,
  shoulder: 0.5, // top and bottom shoulders
  haunchLength: 0.375,
  taperStart: 23.5, // bottom of the aprons
  taperBottom: 1.0, // leg size at the floor after tapering two faces
  roundoverRadius: 0.25,
  roundoverStop: 0.5, // stop this far below the aprons
  miterGap: 1 / 32,
  segmentsPerCircle: 32,
} as const;

export interface Check {
  name: string;
  pass: boolean;
  detail: string;
}

export interface SpikePart {
  name: string;
  mesh: MeshData;
  volume: number;
}

export interface SpikeResult {
  parts: SpikePart[];
  checks: Check[];
  timingsMs: Record<string, number>;
}

/** Signed area of a polygon (positive when counter-clockwise). */
export function polygonArea(poly: Polygon2D): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i] as readonly [number, number];
    const [x1, y1] = poly[(i + 1) % poly.length] as readonly [number, number];
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
}

/**
 * Roundover cutter profile for an edge at `corner`, with the material lying toward `inward`
 * (unit signs per axis). The profile is the square r × r at the corner minus the quarter circle.
 */
export function roundoverProfile(
  corner: readonly [number, number],
  inward: readonly [1 | -1, 1 | -1],
  r: number,
  segmentsPerCircle: number,
): Polygon2D {
  const [cx, cy] = [corner[0] + inward[0] * r, corner[1] + inward[1] * r];
  const steps = Math.max(2, Math.ceil(segmentsPerCircle / 4));
  const pts: [number, number][] = [[corner[0], corner[1]]];
  // Arc from the point on the x-edge to the point on the y-edge, bulging toward the corner.
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * (Math.PI / 2);
    pts.push([cx - inward[0] * r * Math.cos(t), cy - inward[1] * r * Math.sin(t)]);
  }
  // Points run corner → (corner.x, cy) … (cx, corner.y); orient counter-clockwise.
  return polygonArea(pts) < 0 ? pts.reverse() : pts;
}

const now = () => performance.now();

/** Build the leg corner and verify it. Frees every intermediate solid. */
export function buildLegCorner(k: Kernel): SpikeResult {
  const d = DIMS;
  const t: Record<string, number> = {};
  const checks: Check[] = [];
  const live: Solid[] = [];
  const keep = <S extends Solid>(s: S): S => {
    live.push(s);
    return s;
  };
  const check = (name: string, pass: boolean, detail: string) =>
    checks.push({ name, pass, detail });
  // Helpers that free their intermediate solids.
  const boxAt = (size: Vec3, at: Vec3): Solid => {
    const b = k.box(size);
    const moved = k.translate(b, at);
    k.dispose(b);
    return moved;
  };
  const unionOf = (solids: Solid[]): Solid => {
    const u = k.union(solids);
    k.dispose(...solids);
    return u;
  };
  const tagged = (s: Solid, tag: number): Solid => {
    const out = k.tag(s, tag);
    k.dispose(s);
    return out;
  };

  const t0 = now();

  // ---- Aprons: body plus tenon (with haunch) extensions, design §5.4 -------------------------
  const tenonZ0 = d.legHeight - d.apronWidth + d.shoulder;
  const tenonZ1 = d.legHeight - d.shoulder;
  const tenonOffset = (d.apronThickness - d.tenonThickness) / 2;

  const apronABody = keep(
    tagged(
      boxAt(
        [d.apronLength, d.apronThickness, d.apronWidth],
        [d.leg, 0, d.legHeight - d.apronWidth],
      ),
      TAG.apronABlank,
    ),
  );
  const tenonA = keep(
    tagged(
      unionOf([
        boxAt(
          [d.tenonLength, d.tenonThickness, tenonZ1 - tenonZ0],
          [d.leg - d.tenonLength, tenonOffset, tenonZ0],
        ),
        boxAt(
          [d.haunchLength, d.tenonThickness, d.shoulder],
          [d.leg - d.haunchLength, tenonOffset, tenonZ1],
        ),
      ]),
      TAG.tenonA,
    ),
  );
  const apronBBody = keep(
    tagged(
      boxAt(
        [d.apronThickness, d.apronLength, d.apronWidth],
        [0, d.leg, d.legHeight - d.apronWidth],
      ),
      TAG.apronBBlank,
    ),
  );
  const tenonB = keep(
    tagged(
      unionOf([
        boxAt(
          [d.tenonThickness, d.tenonLength, tenonZ1 - tenonZ0],
          [tenonOffset, d.leg - d.tenonLength, tenonZ0],
        ),
        boxAt(
          [d.tenonThickness, d.haunchLength, d.shoulder],
          [tenonOffset, d.leg - d.haunchLength, tenonZ1],
        ),
      ]),
      TAG.tenonB,
    ),
  );

  // Tenons collide inside the leg before mitering [JOIN-10].
  const clash = keep(k.intersect(tenonA, tenonB));
  const clashVolume = k.volume(clash);
  check(
    "tenons collide before mitering",
    clashVolume > 1e-6,
    `overlap ${clashVolume.toFixed(5)} in³`,
  );

  // Miter both tenons on the plane x = y (the corner bisector), leaving a gap.
  const s2 = Math.SQRT1_2;
  const half = d.miterGap / 2;
  const tenonAMitered = keep(k.trimByPlane(tenonA, [s2, -s2, 0], half));
  const tenonBMitered = keep(k.trimByPlane(tenonB, [-s2, s2, 0], half));
  const apronA = keep(k.union([apronABody, tenonAMitered]));
  const apronB = keep(k.union([apronBBody, tenonBMitered]));
  t.aprons = now() - t0;

  // ---- Leg: blank → taper → shaping → joint cuts (design §7.3) -------------------------------
  const t1 = now();
  const legBlank = keep(tagged(k.box([d.leg, d.leg, d.legHeight]), TAG.legBlank));

  // Two-face taper on the inside faces (x = leg, y = leg): keep x - kz <= taperBottom.
  const slope = (d.leg - d.taperBottom) / d.taperStart;
  const n = 1 / Math.hypot(1, slope);
  const taperX = keep(k.trimByPlane(legBlank, [-n, 0, slope * n], -d.taperBottom * n));
  const tapered = keep(k.trimByPlane(taperX, [0, -n, slope * n], -d.taperBottom * n));

  // Stopped roundover on the outside corner edge (x = 0, y = 0), auto-stopped below the aprons.
  const r = d.roundoverRadius;
  const profile = roundoverProfile([0, 0], [1, 1], r, d.segmentsPerCircle);
  const roundoverLength = d.taperStart - d.roundoverStop;
  const cutter = keep(tagged(k.extrude([profile], roundoverLength), TAG.roundoverCutter));
  const rounded = keep(k.subtract(tapered, [cutter]));

  // Mortises: the unmitered tenon footprints (the extra void at the miter is harmless).
  const mortiseA = keep(k.tag(tenonA, TAG.mortiseA));
  const mortiseB = keep(k.tag(tenonB, TAG.mortiseB));
  const leg = keep(k.subtract(rounded, [mortiseA, mortiseB]));
  t.leg = now() - t1;

  // ---- Checks --------------------------------------------------------------------------------
  const t2 = now();
  for (const [name, s] of [
    ["leg", leg],
    ["apron A", apronA],
    ["apron B", apronB],
  ] as const) {
    check(
      `${name} is a valid closed solid`,
      k.isValid(s) && !k.isEmpty(s),
      `valid=${k.isValid(s)}`,
    );
  }

  const pairs = [
    ["leg ∩ apron A", leg, apronA],
    ["leg ∩ apron B", leg, apronB],
    ["apron A ∩ apron B", apronA, apronB],
  ] as const;
  for (const [name, a, b] of pairs) {
    const overlap = keep(k.intersect(a, b));
    const v = k.volume(overlap);
    check(
      `${name} has no overlap (coplanar faces only touch)`,
      v < 1e-9,
      `${v.toExponential(2)} in³`,
    );
  }

  // Analytic volumes.
  const h = d.taperStart;
  const a0 = d.taperBottom;
  const b0 = d.leg;
  const taperedVolume = (h * (a0 * a0 + a0 * b0 + b0 * b0)) / 3 + b0 * b0 * (d.legHeight - h);
  const cutterArea = polygonArea(profile);
  const mortiseVolume = k.volume(tenonA) + k.volume(tenonB) - clashVolume;
  const expectedLeg = taperedVolume - cutterArea * roundoverLength - mortiseVolume;
  const legVolume = k.volume(leg);
  check(
    "leg volume matches taper − roundover − mortises",
    Math.abs(legVolume - expectedLeg) < 1e-6,
    `got ${legVolume.toFixed(6)}, expected ${expectedLeg.toFixed(6)}`,
  );
  // Faceting can only remove up to (arc length × sagitta) of area from the true profile.
  const sagitta = r * (1 - Math.cos(Math.PI / d.segmentsPerCircle));
  const trueArea = r * r - (Math.PI * r * r) / 4;
  check(
    "roundover faceting stays within its chord-error bound",
    cutterArea >= trueArea &&
      cutterArea - trueArea <= ((Math.PI * r) / 2) * sagitta &&
      sagitta <= 0.002,
    `area ${cutterArea.toFixed(6)} vs true ${trueArea.toFixed(6)}, sagitta ${sagitta.toFixed(5)}″`,
  );

  const legMesh = k.toMesh(leg);
  const apronAMesh = k.toMesh(apronA);
  const apronBMesh = k.toMesh(apronB);
  const legTags = new Set(legMesh.tags);
  const wanted = [TAG.legBlank, TAG.mortiseA, TAG.mortiseB, TAG.roundoverCutter];
  check(
    "leg triangles keep their tags (blank, both mortises, roundover)",
    wanted.every((w) => legTags.has(w)),
    `tags ${[...legTags].sort((x, y) => x - y).join(", ")}`,
  );
  const apronTags = new Set(apronAMesh.tags);
  check(
    "apron A triangles keep blank and tenon tags",
    apronTags.has(TAG.apronABlank) && apronTags.has(TAG.tenonA),
    `tags ${[...apronTags].sort((x, y) => x - y).join(", ")}`,
  );
  t.checks = now() - t2;
  t.total = now() - t0;

  const parts: SpikePart[] = [
    { name: "Leg", mesh: legMesh, volume: legVolume },
    { name: "Front apron", mesh: apronAMesh, volume: k.volume(apronA) },
    { name: "Side apron", mesh: apronBMesh, volume: k.volume(apronB) },
  ];
  k.dispose(...live);
  return { parts, checks, timingsMs: t };
}

export type { Vec3 };
