import { expect, type Page, test } from "@playwright/test";

// Pan and zoom with the middle button during a left drag [INPUT-23].

test.use({ viewport: { width: 1400, height: 1000 } });

type P = { x: number; y: number };

test.beforeEach(async ({ page }) => {
  await page.goto("/?demo=table&e2e&select=Shelf");
  await page.waitForFunction(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    return ((window as any).__mnwd?.scene?.objects.size ?? 0) === 8;
  });
});

/** Page coordinates of a world point in the front view. */
async function at(page: Page, p: [number, number, number]): Promise<P> {
  const canvas = await page.locator(".viewport-canvas").boundingBox();
  const s = await page.evaluate((p) => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const r = (window as any).__mnwd.renderer;
    const vp = r.getViewports().find((v: { kind: string }) => v.kind === "front");
    return r.toScreen(vp, new r.world.position.constructor(...p));
  }, p);
  return { x: (canvas?.x ?? 0) + s.x, y: (canvas?.y ?? 0) + s.y };
}

const view = (page: Page) =>
  page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const r = (window as any).__mnwd.renderer;
    const vps = r.getViewports();
    const f = r.frameOf(vps.find((v: { kind: string }) => v.kind === "front"));
    return {
      kinds: vps.map((v: { kind: string }) => v.kind) as string[],
      upp: f.unitsPerPx as number,
      center: f.center.toArray() as number[],
    };
  });

const boxOf = (page: Page, name: string) =>
  page.evaluate((name) => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const w = (window as any).__mnwd;
    const insts = Object.values(w.session.store.current().instances) as {
      id: string;
      name: string;
    }[];
    const i = insts.find((i) => i.name === name);
    return i ? (w.boxOf(i.id) as { min: number[]; max: number[] }) : undefined;
  }, name);

test("draw a board: zoom out, pan and zoom in between its corners, without orbiting", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Board" }).click();
  const a = await at(page, [4, 0, 8]);
  await page.keyboard.down("Shift"); // no snapping; Ctrl+Shift still zooms
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  const v0 = await view(page);

  // Middle: pan. The start stays where it is in the model.
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(a.x + 40, a.y - 20, { steps: 4 });
  const v1 = await view(page);
  expect(v1.upp).toBe(v0.upp);
  expect(v1.center[0]).toBeCloseTo((v0.center[0] ?? 0) - 40 * v0.upp, 6);
  expect((await at(page, [4, 0, 8])).x).toBeCloseTo(a.x + 40, 3);

  // Ctrl, with everything still down: zoom (up = out); without it: pan again.
  await page.keyboard.down("Control");
  await page.mouse.move(a.x + 40, a.y - 80, { steps: 4 });
  const v2 = await view(page);
  expect(v2.upp).toBeGreaterThan(v1.upp * 1.2);
  await page.keyboard.up("Control");
  await page.mouse.move(a.x + 20, a.y - 80, { steps: 4 });
  const v3 = await view(page);
  expect(v3.upp).toBe(v2.upp);
  expect(v3.center[0]).toBeGreaterThan(v2.center[0] ?? 0);

  // Alt doesn't orbit.
  await page.keyboard.down("Alt");
  await page.mouse.move(a.x + 30, a.y - 60, { steps: 4 });
  await page.keyboard.up("Alt");
  expect((await view(page)).kinds).toEqual(v0.kinds);

  // Middle up: the drawing goes on, to a corner found in the new view.
  await page.mouse.up({ button: "middle" });
  const v4 = await view(page);
  const b = await at(page, [16, 0, 11.5]);
  await page.mouse.move(b.x, b.y, { steps: 4 });
  expect(await view(page)).toEqual(v4);
  expect(await boxOf(page, "Board 1")).toBeUndefined();
  await page.mouse.up();
  await page.keyboard.up("Shift");
  const box = await boxOf(page, "Board 1");
  expect(box?.min[0]).toBeCloseTo(4, 3);
  expect(box?.min[2]).toBeCloseTo(8, 3);
  expect(box?.max[0]).toBeCloseTo(16, 3);
  expect(box?.max[2]).toBeCloseTo(11.5, 3);

  // Nothing is left pressed.
  await page.mouse.move(b.x + 50, b.y, { steps: 3 });
  expect(await view(page)).toEqual(v4);
});

test("lifting the pen with the switch still down ends the drawing", async ({ page }) => {
  await page.getByRole("button", { name: "Board" }).click();
  const a = await at(page, [4, 0, 8]);
  const b = await at(page, [16, 0, 11.5]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(b.x + 30, b.y, { steps: 3 });
  await page.mouse.up();
  await expect.poll(() => boxOf(page, "Board 1")).toBeDefined();
  expect((await boxOf(page, "Board 1"))?.max[0]).toBeCloseTo(16, 3);
  await page.mouse.up({ button: "middle" });
  const v = await view(page);
  await page.mouse.move(b.x, b.y, { steps: 3 });
  expect(await view(page)).toEqual(v);
});

test("a handle drag goes by the model, not the screen, when the view moves", async ({ page }) => {
  const before = await boxOf(page, "Shelf");
  const h = await page
    .locator('.viewport-frame[data-view="front"] [data-handle="move:0"] polygon')
    .boundingBox();
  if (!h) throw new Error("no handle");
  const x = h.x + h.width / 2;
  const y = h.y + h.height / 2;
  await page.keyboard.down("Shift"); // no snapping
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 20, y, { steps: 2 });
  const { upp } = await view(page);
  const moved = async () => ((await boxOf(page, "Shelf"))?.min[0] ?? 0) - (before?.min[0] ?? 0);
  const d1 = await moved();
  expect(d1).toBeCloseTo(20 * upp, 2);
  // Panning carries the part along under the pointer: it doesn't move in the model.
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(x + 60, y, { steps: 4 });
  expect(await moved()).toBeCloseTo(d1, 3);
  await page.mouse.up({ button: "middle" });
  // Zoomed in with the wheel, the same movement counts for less.
  await page.mouse.wheel(0, -300);
  await expect.poll(async () => (await view(page)).upp).toBeLessThan(upp);
  const now = (await view(page)).upp;
  await page.mouse.move(x + 80, y, { steps: 2 });
  expect(await moved()).toBeCloseTo(d1 + 20 * now, 2);
  await page.mouse.up();
  await page.keyboard.up("Shift");
});

test("a selection box keeps its first corner in the model as the view pans", async ({ page }) => {
  await page.keyboard.press("Escape");
  const frame = await page.locator('.viewport-frame[data-view="front"]').boundingBox();
  if (!frame) throw new Error("no view");
  const x = frame.x + 30;
  const y = frame.y + frame.height - 40;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y - 60, { steps: 3 });
  const box = page.locator(".select-box");
  await expect.poll(async () => Number(await box.getAttribute("width"))).toBeCloseTo(60, 3);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(x + 100, y - 60, { steps: 3 });
  await page.mouse.up({ button: "middle" });
  await expect.poll(async () => Number(await box.getAttribute("width"))).toBeCloseTo(60, 3);
  await expect.poll(async () => Number(await box.getAttribute("x"))).toBeCloseTo(70, 3);
  await page.mouse.up();
  await expect(box).toHaveCount(0);
});
