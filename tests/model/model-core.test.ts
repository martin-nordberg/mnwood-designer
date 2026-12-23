import { describe, expect, test } from "bun:test";
import { createEmptyModel, FORMAT_VERSION, wrapFile } from "../../src/model/factory.ts";
import { isId, newId, seededIds } from "../../src/model/ids.ts";
import { type JsonObject, migrate } from "../../src/model/migrations/index.ts";
import { validateFile } from "../../src/model/schema.ts";
import type { Model } from "../../src/model/types.ts";
import { decodeFile, encodeFile } from "../../src/persistence/codec.ts";

const utf8 = (s: string) => new TextEncoder().encode(s);

describe("ids", () => {
  test("random ids are 12 base-36 characters and distinct", () => {
    const ids = new Set(Array.from({ length: 2000 }, newId));
    expect(ids.size).toBe(2000);
    for (const id of ids) expect(isId(id)).toBe(true);
  });
  test("seeded ids repeat for the same seed", () => {
    const a = seededIds(7);
    const b = seededIds(7);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});

describe("createEmptyModel", () => {
  test("inch models default to fractions, 1/16 and 1/64, 1/8 slider and 1/16 arrows", () => {
    const m = createEmptyModel();
    expect(m.settings.units).toBe("in");
    expect(m.settings.display).toBe("fraction");
    expect([m.settings.precisionGeneral, m.settings.precisionJoinery]).toEqual([16, 64]);
    expect([m.settings.sliderStep, m.settings.arrowStep]).toEqual([0.125, 0.0625]);
    expect(m.ucsOrigin).toEqual([0, 0, 0]);
    expect(m.sheets).toBeNull();
  });
  test("metric models use millimeters with 5 mm slider stops and 1 mm arrows", () => {
    const m = createEmptyModel({ units: "mm" });
    expect(m.settings.units).toBe("mm");
    expect(m.settings.display).toBe("decimal");
    expect([m.settings.sliderStep, m.settings.arrowStep]).toEqual([5, 1]);
  });
  test("metadata has title and matching created/modified dates", () => {
    const now = new Date("2027-01-02T03:04:05.000Z");
    const m = createEmptyModel({ title: "Bookcase", now });
    expect(m.meta).toEqual({
      title: "Bookcase",
      description: "",
      notes: "",
      created: now.toISOString(),
      modified: now.toISOString(),
    });
  });
  test("an empty model validates and round-trips through the codec", async () => {
    const file = wrapFile(createEmptyModel());
    expect(validateFile(file).ok).toBe(true);
    const r = await decodeFile(await encodeFile(file, false));
    expect(r.ok && r.file).toEqual(file);
  });
});

function boardModel(): Model {
  const m = createEmptyModel();
  m.definitions.d1aaaaaaaaaa = {
    id: "d1aaaaaaaaaa",
    kind: "board",
    shape: { length: 30, width: 3, thickness: 0.75 },
    material: { kind: "species", id: "cherry" },
    grain: "L",
    finish: { kind: "natural" },
    shaping: [],
    notes: "",
  };
  m.instances.i1aaaaaaaaaa = {
    id: "i1aaaaaaaaaa",
    defId: "d1aaaaaaaaaa",
    name: "Board 1",
    placement: { position: [0, 0, 0], rotation: [0, 0, 0, 1], mirrored: false },
    visible: true,
    locked: false,
    inCutList: true,
  };
  m.rootItems.push({ kind: "inst", id: "i1aaaaaaaaaa" });
  return m;
}

describe("schema v1", () => {
  test("accepts a model with a board", () => {
    expect(validateFile(wrapFile(boardModel())).ok).toBe(true);
  });
  test("rejects a part missing from the tree, or listed twice", () => {
    const m = boardModel();
    m.rootItems = [];
    const r1 = validateFile(wrapFile(m));
    expect(!r1.ok && r1.issues.join()).toContain("not in the part tree");
    m.rootItems = [
      { kind: "inst", id: "i1aaaaaaaaaa" },
      { kind: "inst", id: "i1aaaaaaaaaa" },
    ];
    const r2 = validateFile(wrapFile(m));
    expect(!r2.ok && r2.issues.join()).toContain("more than once");
  });
  test("rejects bad edge names and negative sizes", () => {
    const m = boardModel();
    const d = m.definitions.d1aaaaaaaaaa;
    if (d?.kind !== "board") throw new Error();
    d.shaping.push({
      id: "s1aaaaaaaaaa",
      type: "roundover",
      edges: ["W+W-" as never],
      params: { size: { auto: true } },
      stops: { autoAtJoints: true, clearance: 0 },
    });
    expect(validateFile(wrapFile(m)).ok).toBe(false);
    d.shaping = [];
    d.shape.width = -1;
    expect(validateFile(wrapFile(m)).ok).toBe(false);
  });
  test("rejects a key that doesn't match the id", () => {
    const m = boardModel();
    const inst = m.instances.i1aaaaaaaaaa;
    if (!inst) throw new Error();
    inst.id = "somethingels";
    const r = validateFile(wrapFile(m));
    expect(!r.ok && r.issues.join()).toContain("id does not match its key");
  });
});

describe("migrations", () => {
  const v1 = wrapFile(boardModel()) as unknown as JsonObject;

  test("a current file passes through unchanged", () => {
    const r = migrate(v1);
    expect(r.ok && r.file).toEqual(v1);
  });
  test("steps run in order from the file's version to the target", () => {
    const steps = {
      1: (f: JsonObject) => ({ ...f, a: 1 }),
      2: (f: JsonObject) => ({ ...f, b: (f.a as number) + 1 }),
    };
    const r = migrate(v1, steps, 3);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.file.formatVersion).toBe(3);
      expect([r.file.a, r.file.b, r.from]).toEqual([1, 2, 1]);
    }
  });
  test("a missing step or a newer file is refused", () => {
    expect(migrate(v1, {}, 2).ok).toBe(false);
    expect(migrate({ ...v1, formatVersion: FORMAT_VERSION + 1 }).ok).toBe(false);
  });
  test("decodeFile refuses a newer file before validating it", async () => {
    const r = await decodeFile(
      utf8(JSON.stringify({ format: "mnwd", formatVersion: 99, appVersion: "9", model: {} })),
    );
    expect(!r.ok && r.message).toContain("newer version");
  });
});
