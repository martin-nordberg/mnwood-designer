import { expect, test } from "bun:test";
import { releaseVersion } from "../../scripts/release.ts";

test("release versions are the local time as YY.MM.DD.HH.mm, zero-padded", () => {
  expect(releaseVersion(new Date(2026, 11, 26, 13, 18))).toBe("26.12.26.13.18");
  expect(releaseVersion(new Date(2027, 0, 5, 9, 7))).toBe("27.01.05.09.07");
});
