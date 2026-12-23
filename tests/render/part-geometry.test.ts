import { describe, expect, test } from "bun:test";
import { baseTagTable } from "../../src/geometry/tags.ts";
import { END_GRAIN_SHADE, JOINT_HIGHLIGHT, triangleShade } from "../../src/render/partGeometry.ts";

describe("part shading [MAT-05, JOIN-09]", () => {
  const part = {
    tagTable: [...baseTagTable(), { kind: "joint" as const, index: 0, role: "cut" as const }],
  };
  const tag = (face: string) =>
    part.tagTable.findIndex((t) => t.kind === "face" && t.face === face);
  test("end grain is darker, by the grain direction", () => {
    expect(triangleShade(part, tag("L-"), "L", false)).toEqual([
      END_GRAIN_SHADE,
      END_GRAIN_SHADE,
      END_GRAIN_SHADE,
    ]);
    expect(triangleShade(part, tag("T+"), "L", false)).toEqual([1, 1, 1]);
    expect(triangleShade(part, tag("W+"), "W", false)).toEqual([
      END_GRAIN_SHADE,
      END_GRAIN_SHADE,
      END_GRAIN_SHADE,
    ]);
    expect(triangleShade(part, tag("L+"), "none", false)).toEqual([1, 1, 1]);
  });
  test("joint cuts are highlighted only when asked", () => {
    const joint = part.tagTable.length - 1;
    expect(triangleShade(part, joint, "L", false)).toEqual([1, 1, 1]);
    expect(triangleShade(part, joint, "L", true)).toEqual(JOINT_HIGHLIGHT);
  });
});
