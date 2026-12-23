import { describe, expect, test } from "bun:test";
import { BELOW_MARK, formatFraction, formatLength } from "../../src/model/format.ts";
import { parseLength } from "../../src/model/parse.ts";
import { nearlyEqual } from "../../src/model/units.ts";

describe("parseLength (inches)", () => {
  const cases: Array<[string, number]> = [
    ["3.5", 3.5],
    [".75", 0.75],
    ["3", 3],
    ["7/8", 0.875],
    ["3 1/2", 3.5],
    ["3-1/2", 3.5],
    ['3 1/2"', 3.5],
    ["3 1/2 in", 3.5],
    ['3-1/2"', 3.5],
    ["  3   1/2  ", 3.5],
    ["1' 2\"", 14],
    ["1'2\"", 14],
    ["1'", 12],
    ["1'-2 1/2\"", 14.5],
    ["1' 2 1/2", 14.5],
    ["24 - 2*3/4", 22.5],
    ["24-2*3/4", 22.5],
    ["3 - 1/2", 2.5],
    ["10-3", 7],
    ["6 / 4", 1.5],
    ["(3 + 1) * 2", 8],
    ["-3 1/2", -3.5],
    ["2 × 3/4", 1.5],
    ["3 5/16+", 3.3125],
    [`3 5/16${BELOW_MARK}`, 3.3125],
    ["1/2 + 1/4", 0.75],
    ["\u2212 1/4", -0.25],
  ];
  for (const [input, expected] of cases) {
    test(JSON.stringify(input), () => {
      const r = parseLength(input, "in");
      expect(r).toEqual({ ok: true, value: expected });
    });
  }

  const errors: Array<[string, string]> = [
    ["", "Enter a value"],
    ["3mm", "Use inches in an inch model"],
    ["3 cm", 'Unknown unit "cm"'],
    ["3 /", "Incomplete value"],
    ["1/0", "Division by zero"],
    ["4 / (2 - 2)", "Division by zero"],
    ["3..5", 'Bad number "3..5"'],
    ["3 # 4", 'Unexpected "#"'],
    ["(3 + 1", "Incomplete value"],
    ["3 4", 'Unexpected "4"'],
  ];
  for (const [input, message] of errors) {
    test(`error: ${JSON.stringify(input)}`, () => {
      const r = parseLength(input, "in");
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.message).toBe(message);
    });
  }
});

describe("parseLength (millimeters)", () => {
  test("plain and suffixed values", () => {
    expect(parseLength("450", "mm")).toEqual({ ok: true, value: 450 });
    expect(parseLength("450mm", "mm")).toEqual({ ok: true, value: 450 });
    expect(parseLength("450 mm", "mm")).toEqual({ ok: true, value: 450 });
    expect(parseLength("18.5", "mm")).toEqual({ ok: true, value: 18.5 });
    expect(parseLength("600 - 2*18", "mm")).toEqual({ ok: true, value: 564 });
  });
  test("inch notation is rejected", () => {
    expect(parseLength('3"', "mm")).toMatchObject({
      ok: false,
      message: "Use millimeters in a metric model",
    });
    expect(parseLength("1'", "mm")).toMatchObject({
      ok: false,
      message: "Feet are not used in a metric model",
    });
    expect(parseLength("3 in", "mm")).toMatchObject({ ok: false });
  });
  test("error position points at the problem", () => {
    expect(parseLength("12 + x", "mm")).toMatchObject({ ok: false, position: 5 });
  });
});

describe("formatFraction", () => {
  const cases: Array<[number, number, string]> = [
    [3.5, 16, "3 1/2"],
    [0.875, 16, "7/8"],
    [15 / 32, 64, "15/32"],
    [3, 16, "3"],
    [0, 16, "0"],
    [-3.5, 16, "-3 1/2"],
    [3.3, 16, "3 5/16\u2212"],
    [3.32, 16, "3 5/16+"],
    [0.999, 16, "1\u2212"],
    [23 / 32, 16, "3/4\u2212"],
    [23 / 32, 64, "23/32"],
    [-3.32, 16, "-3 5/16\u2212"],
    [0.1 + 0.2, 16, "5/16\u2212"],
    [0.75 + 1e-12, 16, "3/4"],
  ];
  for (const [value, den, expected] of cases) {
    test(`${value} at 1/${den}`, () => {
      expect(formatFraction(value, den)).toBe(expected);
    });
  }
});

describe("formatLength", () => {
  test("inch fractions and decimals", () => {
    expect(formatLength(3.5, { units: "in" })).toBe("3 1/2");
    expect(formatLength(3.5, { units: "in", withUnit: true })).toBe('3 1/2"');
    expect(formatLength(3.5, { units: "in", display: "decimal" })).toBe("3.5");
    expect(formatLength(1 / 3, { units: "in", display: "decimal" })).toBe("0.333");
    expect(formatLength(1 / 64, { units: "in", denominator: 64 })).toBe("1/64");
  });
  test("millimeters", () => {
    expect(formatLength(450, { units: "mm" })).toBe("450");
    expect(formatLength(18.25, { units: "mm" })).toBe("18.3");
    expect(formatLength(18.04, { units: "mm", withUnit: true })).toBe("18 mm");
    expect(formatLength(-0.01, { units: "mm" })).toBe("0");
  });
});

describe("round trip", () => {
  test("every 1/64 step from -2 to 50 inches parses back exactly", () => {
    for (let i = -128; i <= 3200; i++) {
      const value = i / 64;
      const text = formatFraction(value, 64);
      const r = parseLength(text, "in");
      expect(r).toEqual({ ok: true, value });
    }
  });
  test("formatted inexact values parse back to the shown value", () => {
    const r = parseLength(formatFraction(3.3, 16), "in");
    expect(r).toEqual({ ok: true, value: 3.3125 });
  });
});

describe("tolerance", () => {
  test("nearlyEqual uses the unit tolerance", () => {
    expect(nearlyEqual(1, 1.0009, "in")).toBe(true);
    expect(nearlyEqual(1, 1.002, "in")).toBe(false);
    expect(nearlyEqual(100, 100.009, "mm")).toBe(true);
    expect(nearlyEqual(100, 100.02, "mm")).toBe(false);
  });
});
