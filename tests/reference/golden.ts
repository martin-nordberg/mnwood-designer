/** Shared checks for the golden reference projects (implementation plan §§4–5). */

import { expect } from "bun:test";
import { readFileSync } from "node:fs";
import { CollisionChecker } from "../../src/collision/narrow.ts";
import type { Kernel } from "../../src/geometry/kernel/interface.ts";
import { jointContributions } from "../../src/joints/contributions.ts";
import { jointState } from "../../src/joints/state.ts";
import { formatForSettings } from "../../src/model/format.ts";
import type { Model } from "../../src/model/types.ts";
import { cutList } from "../../src/outputs/cutlist.ts";
import { hardwareList, hardwareSizeText } from "../../src/outputs/hardwareList.ts";
import {
  defaultSheets,
  STANDARD_SCALES,
  sheetRegions,
  viewExtent,
} from "../../src/outputs/sheets/layout.ts";
import { decodeFile } from "../../src/persistence/codec.ts";
import { GeometryService } from "../../src/worker/service.ts";

export const fmt = (m: Model) => (v: number) => formatForSettings(v, m.settings);

export const rows = (m: Model) =>
  cutList(m).map(
    (r) =>
      `${r.label} | ${r.name} | ${r.qty} | ${fmt(m)(r.length)} × ${fmt(m)(r.width)} × ${fmt(m)(r.thickness)} | ${r.material}`,
  );

export const hardwareRows = (m: Model) =>
  hardwareList(m).map((r) => `${r.name} | ${r.qty} | ${hardwareSizeText(r, fmt(m))}`);

export async function open(file: string): Promise<Model> {
  const bytes = readFileSync(new URL(`../fixtures/${file}`, import.meta.url));
  const r = await decodeFile(new Uint8Array(bytes));
  if (!r.ok) throw new Error(`${r.message}: ${r.details.join("; ")}`);
  return r.file.model;
}

/**
 * Every joint valid, every part built without errors, and no two parts overlapping, by the
 * same narrow-phase check the app runs [COLL-01].
 */
export function sound(kernel: Kernel, m: Model) {
  for (const j of Object.values(m.joints)) {
    const st = jointState(m, j);
    expect(st.ok ? "ok" : st.reason, j.type).toBe("ok");
  }
  const svc = new GeometryService(kernel, jointContributions);
  svc.init(m);
  for (const id of Object.keys(m.instances)) {
    const p = svc.partOf(id)?.part;
    expect(p?.errors, m.instances[id]?.name).toEqual([]);
    expect(p?.volume ?? 0).toBeGreaterThan(0);
  }
  const r = new CollisionChecker(kernel).check(m, (id) => svc.partOf(id) as never);
  expect(r.overlaps.map((o) => `${m.instances[o.a]?.name} / ${m.instances[o.b]?.name}`)).toEqual(
    [],
  );
  return svc;
}

/** Default sheets: the overall views at a standard scale, inside the view area. */
export function drawings(m: Model) {
  const sheets = defaultSheets(m);
  const overall = sheets[0];
  if (!overall) throw new Error("no sheets");
  const [ax, ay, aw, ah] = sheetRegions(overall, "in").area;
  for (const v of overall.views) {
    if (v.source !== "iso") expect(STANDARD_SCALES.in).toContain(v.scale);
    const e = viewExtent(m, v);
    const w = (e[2] - e[0]) * v.scale;
    const h = (e[3] - e[1]) * v.scale;
    expect(v.position[0] - w / 2).toBeGreaterThanOrEqual(ax - 1e-6);
    expect(v.position[1] - h / 2).toBeGreaterThanOrEqual(ay - 1e-6);
    expect(v.position[0] + w / 2).toBeLessThanOrEqual(ax + aw + 1e-6);
    expect(v.position[1] + h / 2).toBeLessThanOrEqual(ay + ah + 1e-6);
  }
  return sheets;
}
