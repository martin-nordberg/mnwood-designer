import { expect, type Page, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

type Inst = { name: string; defId: string };
type Box = { min: number[]; max: number[] };

/** One large view of the given kind, zoomed out so the test points fit. */
async function single(page: Page, view: "Front" | "Top") {
  await page.getByRole("button", { name: "One view" }).click();
  await page.waitForFunction(
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    () => (window as any).__mnwd.renderer.getViewports().length === 1,
  );
  await page
    .locator(".viewport-frame .view-cube")
    .first()
    .locator(".view-cube-face")
    .last()
    .click({ button: "right" });
  await page
    .getByRole("menu", { name: "Context menu" })
    .getByRole("menuitem", { name: new RegExp(`^${view}( |$)`) })
    .click();
  await page.waitForFunction(
    (k) =>
      // biome-ignore lint/suspicious/noExplicitAny: test hook
      (window as any).__mnwd.renderer.getViewports()[0]?.kind === k,
    view.toLowerCase(),
  );
  await page.waitForTimeout(400); // the view change animates
  await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const r = (window as any).__mnwd.renderer;
    r.zoom(r.getViewports()[0], 3, { x: 0, y: 0 });
  });
}

/** Page coordinates of a world point in a view of the given kind. */
async function at(page: Page, view: string, p: [number, number, number]) {
  const canvas = await page.locator(".viewport-canvas").boundingBox();
  const s = await page.evaluate(
    ({ view, p }) => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook
      const r = (window as any).__mnwd.renderer;
      const vp = r.getViewports().find((v: { kind: string }) => v.kind === view);
      return r.toScreen(vp, new r.world.position.constructor(...p));
    },
    { view, p },
  );
  return { x: (canvas?.x ?? 0) + s.x, y: (canvas?.y ?? 0) + s.y };
}

/** The newest part: name, shape and world box (rounded). */
function newest(page: Page) {
  return page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const w = window as any;
    const m = w.__mnwd.session.store.current();
    const insts = Object.values(m.instances) as Inst[];
    const inst = insts.at(-1) as Inst & { id: string };
    const box: Box | undefined = w.__mnwd.boxOf?.(inst.id);
    return {
      name: inst.name,
      count: insts.length,
      shape: m.definitions[inst.defId].shape,
      kind: m.definitions[inst.defId].kind,
      box,
    };
  });
}

async function drag(page: Page, a: { x: number; y: number }, b: { x: number; y: number }) {
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 3 });
  await page.mouse.move(b.x, b.y, { steps: 3 });
}

test.beforeEach(async ({ page }) => {
  await page.goto("/?demo=table&e2e");
  await page.waitForFunction(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    return ((window as any).__mnwd?.scene?.objects.size ?? 0) === 8;
  });
});

test("drag a board in the Front view: L along the longer side, stock thickness toward the viewer [SEL-01, SEL-04, SEL-05]", async ({
  page,
}) => {
  // Dimensions off, and fitted without room for them: the drag starts where the right-hand
  // column of them would be, and snapping steps follow the zoom.
  await page.locator("body").press("d");
  await expect(page.locator(".dimensions")).toHaveCount(0);
  await page.locator("body").press("z");
  await single(page, "Front");
  await page.getByRole("button", { name: "Board" }).click();
  await expect(page.locator(".status-prompt")).toContainText("Drag a rectangle to create a board");
  await drag(page, await at(page, "front", [30, 0, 12]), await at(page, "front", [54, 0, 15.5]));
  // Live size while dragging.
  await expect(page.locator(".create-size")).toHaveText('24" × 3 1/2"');
  await page.mouse.up();
  const n = await newest(page);
  expect(n).toMatchObject({
    name: "Board 1",
    count: 9,
    kind: "board",
    shape: { length: 24, width: 3.5, thickness: 0.75 },
  });
  expect(n.box).toEqual({ min: [30, -0.75, 12], max: [54, 0, 15.5] });
  await expect(
    page.locator(".shell-right").getByRole("combobox", { name: "Part name" }),
  ).toHaveValue("Board 1");
});

test("typing during the drag gives an exact size; Escape cancels a drag [SEL-15]", async ({
  page,
}) => {
  await single(page, "Front");
  await page.getByRole("button", { name: "Board" }).click();
  await drag(page, await at(page, "front", [30, 0, 2]), await at(page, "front", [50, 0, 5]));
  await page.keyboard.type("30, 4");
  await expect(page.getByRole("textbox", { name: "Exact L, W" })).toHaveValue("30, 4");
  await page.keyboard.press("Enter");
  await page.mouse.up();
  expect(await newest(page)).toMatchObject({
    count: 9,
    shape: { length: 30, width: 4 },
    box: { min: [30, -0.75, 2], max: [60, 0, 6] },
  });
  await drag(page, await at(page, "front", [30, 0, 10]), await at(page, "front", [40, 0, 12]));
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect((await newest(page)).count).toBe(9);
  // Escape again leaves the tool.
  await page.keyboard.press("Escape");
  await expect(page.locator(".status-prompt")).toContainText("Shift-click adds");
});

test("starting on a face puts the new part flush on it; cylinders take the diameter [SEL-03, SEL-06]", async ({
  page,
}) => {
  await single(page, "Top");
  await page.getByRole("button", { name: "Board" }).click();
  // In the Top view, over the table top (z 27.25..28).
  await drag(page, await at(page, "top", [5, 5, 28]), await at(page, "top", [13, 11, 28]));
  await page.mouse.up();
  expect((await newest(page)).box).toEqual({ min: [5, 5, 28], max: [13, 11, 28.75] });
  // Empty space in the Top view: the UCS plane (z = 0), extruding up toward the viewer.
  await page.getByRole("button", { name: "Cylinder" }).click();
  await drag(page, await at(page, "top", [30, -6, 0]), await at(page, "top", [38, -5.5, 0]));
  await page.mouse.up();
  const c = await newest(page);
  expect(c).toMatchObject({
    name: "Dowel 1",
    kind: "cylinder",
    shape: { length: 8, diameter: 0.375 },
  });
  expect(c.box).toEqual({ min: [30, -6.1875, 0], max: [38, -5.8125, 0.375] });
});

test("the pointer snaps to corners, with a marker; Shift turns snapping off [SEL-16, SEL-18]", async ({
  page,
}) => {
  await single(page, "Front");
  await page.getByRole("button", { name: "Board" }).click();
  // Near Leg 1's top outside corner (0, 27.25), a few pixels off.
  const corner = await at(page, "front", [0, 0, 27.25]);
  await page.mouse.move(corner.x + 4, corner.y + 3);
  await page.mouse.move(corner.x + 5, corner.y + 3);
  await expect(page.locator('.snap-marker[data-snap="vertex"]')).toBeVisible();
  // Drag from the corner: the new board starts exactly there.
  await page.mouse.down();
  const end = await at(page, "front", [-12, 0, 33]);
  await page.mouse.move(end.x, end.y, { steps: 4 });
  await page.mouse.up();
  const b = await newest(page);
  expect(b.box?.max[0]).toBe(0);
  expect(b.box?.min[2]).toBe(27.25);
  // With Shift, no marker and no snapping.
  await page.keyboard.down("Shift");
  await page.mouse.move(corner.x + 4, corner.y + 3);
  await page.mouse.move(corner.x + 5, corner.y + 3);
  await expect(page.locator(".snap-marker")).toHaveCount(0);
  await page.keyboard.up("Shift");
});

test("a custom stock size can be typed [SEL-02]; panels pick a sheet material [PART-03]", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Board" }).click();
  await page.getByRole("combobox", { name: "Stock thickness" }).selectOption("custom");
  const custom = page.getByRole("textbox", { name: "Custom thickness" });
  await custom.fill("1 1/8");
  await custom.press("Enter");
  await expect(
    page.getByRole("combobox", { name: "Stock thickness" }).locator("option:checked"),
  ).toHaveText('1 1/8"');
  await single(page, "Front");
  await page.getByRole("button", { name: "Panel" }).click();
  await page.getByRole("combobox", { name: "Material of the new part" }).selectOption("mdf");
  await drag(page, await at(page, "front", [30, 0, 2]), await at(page, "front", [42, 0, 20]));
  await page.mouse.up();
  const p = await newest(page);
  expect(p).toMatchObject({ name: "Panel 1", kind: "panel", shape: { length: 18, width: 12 } });
  // Its solid builds: a drawn panel once lacked its banding and stayed empty.
  await page.waitForFunction(
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    () => ((window as any).__mnwd.scene.objects.size ?? 0) === 9,
  );
  await page.waitForTimeout(300);
  const problems = await page.evaluate(() =>
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    (window as any).__mnwd.session.problems.all().map((x: { message: string }) => x.message),
  );
  expect(problems.filter((m: string) => m.includes("could not be built"))).toEqual([]);
});
