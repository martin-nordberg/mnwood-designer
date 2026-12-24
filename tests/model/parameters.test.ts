import { describe, expect, test } from "bun:test";
import { namesIn, renameIn, resolveParameters } from "../../src/model/parameters.ts";
import { isParameterName, parseLength } from "../../src/model/parse.ts";

const inch = { settings: { units: "in" } } as never;

describe("names in expressions [PARAM-05]", () => {
  const names = { case_width: 30, stock: 0.75, w2: 2 };
  test("parse with names, and report the names used", () => {
    expect(parseLength("case_width - 2*stock", "in", names)).toEqual({
      ok: true,
      value: 28.5,
      names: ["case_width", "stock"],
    });
    expect(parseLength("(case_width - 1 1/2) / w2", "in", names)).toMatchObject({
      ok: true,
      value: 14.25,
    });
    expect(parseLength("stock*stock + stock", "in", names)).toMatchObject({ names: ["stock"] });
  });
  test("units still follow numbers; unknown names are errors at their position", () => {
    expect(parseLength("3 in + stock", "in", names)).toMatchObject({ ok: true, value: 3.75 });
    expect(parseLength("2mm", "mm")).toEqual({ ok: true, value: 2 });
    expect(parseLength("width - 1", "in", names)).toEqual({
      ok: false,
      message: 'Unknown name "width"',
      position: 0,
    });
    expect(parseLength("1 + stock", "in")).toMatchObject({ ok: false, position: 4 });
    expect(parseLength("3 ft", "in")).toMatchObject({ ok: false, message: 'Unknown unit "ft"' });
  });
  test("valid names", () => {
    expect(isParameterName("case_width")).toBe(true);
    expect(isParameterName("_a1")).toBe(true);
    expect(isParameterName("1a")).toBe(false);
    expect(isParameterName("in")).toBe(false);
    expect(isParameterName("a b")).toBe(false);
  });
});

describe("resolving parameters", () => {
  test("in dependency order, whatever the list order", () => {
    const r = resolveParameters(
      [
        { name: "shelf", expr: "case_width - 2*stock" },
        { name: "case_width", expr: "30" },
        { name: "stock", expr: "3/4" },
      ],
      inch,
    );
    expect(r).toEqual({ values: { case_width: 30, stock: 0.75, shelf: 28.5 }, errors: {} });
  });
  test("cycles, bad expressions and what depends on them are errors", () => {
    const r = resolveParameters(
      [
        { name: "a", expr: "b + 1" },
        { name: "b", expr: "a * 2" },
        { name: "c", expr: "a + 1" },
        { name: "d", expr: "3 *" },
        { name: "e", expr: "12" },
      ],
      inch,
    );
    expect(r.values).toEqual({ e: 12 });
    expect(r.errors.a).toContain("Refers back to itself");
    expect(r.errors.b).toContain("Refers back to itself");
    expect(r.errors.c).toBe("Uses a, which has an error");
    expect(r.errors.d).toBeDefined();
  });
  test("names in an expression, and renaming whole words only", () => {
    expect(namesIn("stock + stock2 * 3 in", new Set(["stock", "stock2", "in"]))).toEqual([
      "stock",
      "stock2",
      "in",
    ]);
    expect(renameIn("stock + stock2 - (stock)", "stock", "thick")).toBe("thick + stock2 - (thick)");
  });
});
