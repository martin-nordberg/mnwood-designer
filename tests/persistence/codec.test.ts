import { describe, expect, test } from "bun:test";
import { createEmptyModel, wrapFile } from "../../src/model/factory.ts";
import type { MnwdFile, PartDefinition, SavedView, ViewId } from "../../src/model/types.ts";
import { decodeFile, encodeFile, isGzip } from "../../src/persistence/codec.ts";
import { generateBench } from "../../src/spike/bench/model.ts";

const bench = generateBench() as MnwdFile;
const utf8 = (s: string) => new TextEncoder().encode(s);

describe("decodeFile", () => {
  test("reads plain JSON", async () => {
    const r = await decodeFile(await encodeFile(bench, false));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.gzipped).toBe(false);
      expect(Object.keys(r.file.model.instances).length).toBe(500);
    }
  });

  test("detects and reads gzip, which is much smaller", async () => {
    const plain = await encodeFile(bench, false);
    const packed = await encodeFile(bench, true);
    expect(isGzip(packed)).toBe(true);
    expect(packed.length).toBeLessThan(plain.length / 5);
    const r = await decodeFile(packed);
    expect(r.ok && r.gzipped).toBe(true);
    if (r.ok) expect(r.file).toEqual(bench);
  });

  test("the bench fixture on disk validates", async () => {
    const bytes = new Uint8Array(
      await Bun.file(new URL("../fixtures/bench-500.mnwd", import.meta.url)).arrayBuffer(),
    );
    const t0 = performance.now();
    const r = await decodeFile(bytes);
    console.log(
      `decode bench-500 (${(bytes.length / 1024).toFixed(0)} KB): ${(performance.now() - t0).toFixed(1)} ms`,
    );
    expect(r.ok).toBe(true);
  });

  test("opens a panel saved without its banding (1.0.0's Create tool left it out)", async () => {
    const file = wrapFile(createEmptyModel({}));
    file.model.definitions["d1"] = {
      id: "d1",
      kind: "panel",
      shape: { length: 24, width: 12, thickness: 0.75 },
      material: { kind: "sheet", id: "baltic-birch" },
      grain: "L",
      finish: { kind: "natural" },
      shaping: [],
      notes: "",
    } as unknown as PartDefinition;
    const r = await decodeFile(utf8(JSON.stringify(file)));
    expect(r.ok).toBe(true);
    const def = r.ok ? r.file.model.definitions["d1"] : undefined;
    expect(def?.kind === "panel" && def.shape.banding).toEqual({});
  });

  test("keeps a saved view's perspective and distance, and opens views saved without them", async () => {
    const file = wrapFile(createEmptyModel({}));
    const view = (id: string, extra: object): SavedView => ({
      id: id as ViewId,
      name: id,
      camera: { kind: "iso", rotation: [0, 0, 0, 1], center: [0, 0, 0], unitsPerPx: 0.1, ...extra },
      visibility: {},
      explode: 0,
      xray: false,
    });
    const [close, flat] = ["v1", "v2"];
    file.model.savedViews[close] = view(close, { perspective: true, distance: 1 });
    file.model.savedViews[flat] = view(flat, {});
    const r = await decodeFile(utf8(JSON.stringify(file)));
    expect(r.ok).toBe(true);
    const views = r.ok ? r.file.model.savedViews : {};
    expect(views[close]?.camera.perspective).toBe(true);
    expect(views[close]?.camera.distance).toBe(1);
    expect(views[flat]?.camera.perspective).toBeUndefined();
  });

  test("keeps a saved view's section plane, and opens views saved without one", async () => {
    const file = wrapFile(createEmptyModel({}));
    const base: SavedView = {
      id: "v1" as ViewId,
      name: "Leg joint",
      camera: { kind: "iso", rotation: [0, 0, 0, 1], center: [0, 0, 0], unitsPerPx: 0.1 },
      visibility: {},
      explode: 0,
      xray: false,
    };
    const section: SavedView["section"] = {
      normal: [0, -1, 0],
      point: [1, 2, 3],
      ref: { instId: "leg", face: "W-", offset: 0.375 },
      on: true,
      scope: ["leg"],
      ghost: true,
    };
    const [cut, whole] = ["v1", "v2"];
    file.model.savedViews[cut] = { ...base, section };
    file.model.savedViews[whole] = { ...base, id: whole as ViewId };
    const r = await decodeFile(utf8(JSON.stringify(file)));
    expect(r.ok).toBe(true);
    const views = r.ok ? r.file.model.savedViews : {};
    expect(views[cut]?.section).toEqual(section);
    expect(views[whole]?.section).toBeUndefined();
    // A bad face name is refused, not silently dropped.
    const bad = structuredClone(file);
    (
      bad.model.savedViews[cut] as unknown as { section: { ref: { face: string } } }
    ).section.ref.face = "Q+";
    expect((await decodeFile(utf8(JSON.stringify(bad)))).ok).toBe(false);
  });

  test("refuses a file from a newer version with a clear message", async () => {
    const r = await decodeFile(
      utf8(JSON.stringify({ ...bench, formatVersion: 99, appVersion: "9.0.0" })),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain("newer version");
  });

  test("names the bad field", async () => {
    const broken = structuredClone(bench);
    const first = Object.values(broken.model.definitions)[0];
    if (!first) throw new Error("no definition");
    (first.shape as { length: unknown }).length = "long";
    const r = await decodeFile(utf8(JSON.stringify(broken)));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.details.join("\n")).toContain(`model.definitions.${first.id}.shape.length`);
  });

  test("catches dangling references", async () => {
    const broken = structuredClone(bench);
    const joint = Object.values(broken.model.joints)[0];
    if (!joint) throw new Error("no joint");
    joint.host.inst = "nosuchpart00";
    const r = await decodeFile(utf8(JSON.stringify(broken)));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.details.join("\n")).toContain("missing part");
  });

  test("rejects other files without throwing", async () => {
    for (const bytes of [
      utf8("not json"),
      utf8('{"format":"other"}'),
      new Uint8Array([0x1f, 0x8b, 1, 2, 3]),
      new Uint8Array([0xff, 0xfe, 0xfd]),
      new Uint8Array(),
    ]) {
      const r = await decodeFile(bytes);
      expect(r.ok).toBe(false);
    }
  });
});
