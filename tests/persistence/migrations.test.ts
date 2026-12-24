/**
 * Migration fixtures [NFR-54]: one frozen file per format version, under
 * tests/fixtures/migrations/ (v1.mnwd, v2.mnwd…). Each must still open in this version of the
 * app, through every migration step since, with everything it holds intact.
 */

import { beforeAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import type { Kernel } from "../../src/geometry/kernel/interface.ts";
import { createManifoldKernel } from "../../src/geometry/kernel/manifold.ts";
import { jointContributions } from "../../src/joints/contributions.ts";
import { FORMAT_VERSION } from "../../src/model/factory.ts";
import type { PartKind } from "../../src/model/types.ts";
import { decodeFile, encodeFile } from "../../src/persistence/codec.ts";
import { GeometryService } from "../../src/worker/service.ts";

const fixture = (v: number) => new URL(`../fixtures/migrations/v${v}.mnwd`, import.meta.url);
const versions = Array.from({ length: FORMAT_VERSION }, (_, i) => i + 1);

let kernel: Kernel;
beforeAll(async () => {
  kernel = await createManifoldKernel();
});

describe("migration fixtures [NFR-54]", () => {
  test("there is a fixture for every format version up to the current one", () => {
    for (const v of versions) expect(existsSync(fixture(v))).toBe(true);
  });

  for (const v of versions)
    test(`format version ${v} opens, migrated to ${FORMAT_VERSION}, and re-saves unchanged`, async () => {
      const r = await decodeFile(readFileSync(fixture(v)));
      if (!r.ok) throw new Error(`${r.message}: ${r.details?.join("; ")}`);
      expect(r.migratedFrom).toBe(v < FORMAT_VERSION ? v : undefined);
      expect(r.file.formatVersion).toBe(FORMAT_VERSION);
      const again = await decodeFile(await encodeFile(r.file, true));
      expect(again.ok && again.file.model).toEqual(r.file.model);
    });

  test("the version 1 fixture holds every kind of thing version 1 can store", async () => {
    const r = await decodeFile(readFileSync(fixture(1)));
    if (!r.ok) throw new Error(r.message);
    const m = r.file.model;
    const kinds = new Set(Object.values(m.definitions).map((d) => d.kind));
    const all: PartKind[] = [
      "board",
      "panel",
      "cylinder",
      "turned",
      "profile",
      "bentLam",
      "solid",
      "hardware",
    ];
    for (const k of all) expect(kinds).toContain(k);
    const ops = new Set(Object.values(m.definitions).flatMap((d) => d.shaping.map((o) => o.type)));
    for (const t of ["raisedPanel", "roundover", "taper", "arc", "hole"] as const)
      expect(ops).toContain(t);
    expect(Object.keys(m.joints).length).toBeGreaterThan(10);
    expect(Object.keys(m.assemblies).length).toBeGreaterThan(0);
    expect(Object.keys(m.linkGroups).length).toBeGreaterThan(0);
    expect(Object.keys(m.colors).length).toBe(1);
    expect(m.parameters?.[0]).toEqual({ name: "Reveal", expr: "1/8" });
    expect(Object.values(m.definitions).some((d) => d.gluedUp?.boards === 2)).toBe(true);
    expect(m.stock.sheetCuts).toBe("crosscut");
    expect(m.settings.humidityRange).toEqual([5, 11]);
    const view = Object.values(m.savedViews)[0];
    expect(view?.explode).toBe(0.4);
    const sheet = m.sheets?.find((s) => s.id === "v1-sheet");
    expect(sheet?.views[0]?.source).toBe(view?.id);
    expect(sheet?.annotations?.[0]?.kind).toBe("note");
  });

  test("every part in the version 1 fixture still builds", async () => {
    const r = await decodeFile(readFileSync(fixture(1)));
    if (!r.ok) throw new Error(r.message);
    const svc = new GeometryService(kernel, jointContributions);
    svc.init(r.file.model);
    for (const id of Object.keys(r.file.model.instances)) {
      const p = svc.partOf(id as never)?.part;
      expect({ id, errors: p?.errors ?? ["missing"] }).toEqual({ id, errors: [] });
      expect(p?.volume ?? 0).toBeGreaterThan(0);
    }
  });
});
