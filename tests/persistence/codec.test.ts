import { describe, expect, test } from "bun:test";
import { decodeFile, encodeFile, isGzip } from "../../src/persistence/codec.ts";
import type { MnwdFileV1 } from "../../src/persistence/schema.ts";
import { generateBench } from "../../src/spike/bench/model.ts";

const bench = generateBench() as MnwdFileV1;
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
