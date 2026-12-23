import { describe, expect, test } from "bun:test";
import { demoTable } from "../../src/app/demo.ts";
import { setFinish } from "../../src/commands/finishCommands.ts";
import { createModelStore } from "../../src/commands/store.ts";
import { materialInfo } from "../../src/data/index.ts";
import { wrapFile } from "../../src/model/factory.ts";
import {
  BASIC_PALETTE,
  colorId,
  colorLabel,
  customColor,
  displayColor,
  PALETTE_FORMAT,
  paintColor,
  paletteFile,
  parsePaletteFile,
  uniqueName,
} from "../../src/model/paint.ts";
import { decodeFile, encodeFile } from "../../src/persistence/codec.ts";

const defOf = (name: string) => {
  const m = demoTable();
  const inst = Object.values(m.instances).find((i) => i.name === name);
  return { m, defId: inst?.defId as string };
};

describe("paint colors [MAT-07, MAT-08]", () => {
  test("a palette color's id is stable; free colors get their hex", () => {
    const c = { number: "SW 7008", name: "Alabaster", hex: "#EDEAE0" };
    expect(colorId("Sherwin-Williams", c)).toBe("sherwin-williams-sw-7008");
    expect(colorId("Sherwin-Williams", { ...c, hex: "#000000" })).toBe("sherwin-williams-sw-7008");
    expect(colorId("Mine", { number: "", name: "Barn red", hex: "#7c2a24" })).toBe("mine-barn-red");
    expect(customColor("#AABBCC")).toEqual({
      id: "custom-aabbcc",
      palette: "",
      number: "",
      name: "#aabbcc",
      hex: "#aabbcc",
    });
    expect(colorLabel(paintColor("Sherwin-Williams", c))).toBe("SW 7008 Alabaster");
  });

  test("painting copies the color into the model; parts draw in it; unpainting drops it [MAT-13]", () => {
    const { m, defId } = defOf("Front apron");
    const store = createModelStore(m);
    const red = paintColor(BASIC_PALETTE.name, BASIC_PALETTE.colors[5] as never);
    const def = () => store.current().definitions[defId];
    expect(displayColor(store.current(), def() as never)).toBe(
      materialInfo(def()?.material as never).color,
    );
    const r = store.dispatch(setFinish, {
      defs: [defId],
      finish: { kind: "paint", colorId: red.id },
      color: red,
    });
    expect(r.ok).toBe(true);
    expect(store.current().colors[red.id]).toEqual(red);
    expect(displayColor(store.current(), def() as never)).toBe("#7c2a24");
    store.dispatch(setFinish, { defs: [defId], finish: { kind: "natural" } });
    expect(store.current().colors).toEqual({});
    store.undo();
    expect(store.current().colors[red.id]).toEqual(red);
  });

  test("a color that's neither given nor in the model is refused", () => {
    const { m, defId } = defOf("Front apron");
    const store = createModelStore(m);
    const r = store.dispatch(setFinish, {
      defs: [defId],
      finish: { kind: "paint", colorId: "nope" },
    });
    expect(r.ok).toBe(false);
  });

  test("the model's colors travel in the file", async () => {
    const { m, defId } = defOf("Top");
    const store = createModelStore(m);
    const c = customColor("#123456");
    store.dispatch(setFinish, {
      defs: [defId],
      finish: { kind: "paint", colorId: c.id },
      color: c,
    });
    const bytes = await encodeFile(wrapFile(store.current()), false);
    const back = await decodeFile(bytes);
    if (!back.ok) throw new Error(back.message);
    expect(back.file.model.colors[c.id]?.hex).toBe("#123456");
    expect(back.file.model.definitions[defId]?.finish).toEqual({ kind: "paint", colorId: c.id });
  });
});

describe("palette files [MAT-13]", () => {
  test("export and import round trip", () => {
    const text = paletteFile([{ ...BASIC_PALETTE, approximate: true }]);
    expect(JSON.parse(text).format).toBe(PALETTE_FORMAT);
    const r = parsePaletteFile(text);
    if (!r.ok) throw new Error(r.message);
    expect(r.palettes).toEqual([
      { name: "Basic colors", approximate: true, colors: BASIC_PALETTE.colors },
    ]);
  });

  test("bad files say what's wrong", () => {
    const msg = (r: ReturnType<typeof parsePaletteFile>) => (r.ok ? "" : r.message);
    expect(msg(parsePaletteFile("{"))).toMatch(/isn't JSON/);
    const bad = parsePaletteFile(
      JSON.stringify({
        format: PALETTE_FORMAT,
        version: 1,
        palettes: [{ name: "X", colors: [{ hex: "red" }] }],
      }),
    );
    expect(msg(bad)).toMatch(/palettes\.0\.colors\.0\.hex/);
  });

  test("names stay unique", () => {
    expect(uniqueName("Kitchen", ["Bath"])).toBe("Kitchen");
    expect(uniqueName("Kitchen", ["Kitchen", "Kitchen (2)"])).toBe("Kitchen (3)");
  });
});
