import { expect, type Page, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

// biome-ignore lint/suspicious/noExplicitAny: test hook
const hook = (page: Page) => page.evaluate(() => !!(window as any).__mnwd?.scene);

test.beforeEach(async ({ page }) => {
  await page.goto("/?demo=table&e2e&select=Shelf");
  await page.waitForFunction(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    return ((window as any).__mnwd?.scene?.objects.size ?? 0) === 8;
  });
  expect(await hook(page)).toBe(true);
});

test("a right-drag opens the pie menu; flicking right and releasing picks Joint [INPUT-21]", async ({
  page,
}) => {
  const box = await page.locator('.viewport-frame[data-view="top"]').boundingBox();
  if (!box) throw new Error("no view");
  const x = box.x + 30;
  const y = box.y + box.height - 120;
  await page.mouse.move(x, y);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(x + 30, y, { steps: 3 });
  const pie = page.getByRole("menu", { name: "Pie menu" });
  await expect(pie).toBeVisible();
  await page.mouse.move(x + 70, y + 4, { steps: 3 });
  await expect(pie.getByRole("menuitem", { name: "Joint" })).toHaveAttribute(
    "aria-current",
    "true",
  );
  await page.mouse.up({ button: "right" });
  await expect(pie).toHaveCount(0);
  await expect(page.getByRole("menu", { name: "Context menu" })).toHaveCount(0);
  // biome-ignore lint/suspicious/noExplicitAny: test hook
  expect(await page.evaluate(() => (window as any).__mnwd.session.ui.tool())).toBe("joint");
});

test("released in the middle, the pie picks nothing", async ({ page }) => {
  const box = await page.locator('.viewport-frame[data-view="top"]').boundingBox();
  if (!box) throw new Error("no view");
  const x = box.x + 30;
  const y = box.y + box.height - 120;
  await page.mouse.move(x, y);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(x + 30, y, { steps: 3 });
  await page.mouse.move(x + 3, y, { steps: 3 });
  await page.mouse.up({ button: "right" });
  await expect(page.getByRole("menu", { name: "Pie menu" })).toHaveCount(0);
  // biome-ignore lint/suspicious/noExplicitAny: test hook
  expect(await page.evaluate(() => (window as any).__mnwd.session.ui.tool())).toBe("select");
});

/** Drag the front view's X move arrow 80 px with a pen at this pressure, without snapping. */
async function penDrag(page: Page, pressure: number) {
  const front = page.locator('.viewport-frame[data-view="front"]');
  const b = await front.locator('[data-handle="move:0"] polygon').boundingBox();
  if (!b) throw new Error("no handle");
  const x = b.x + b.width / 2;
  const y = b.y + b.height / 2;
  const cdp = await page.context().newCDPSession(page);
  const send = (
    type: "mouseMoved" | "mousePressed" | "mouseReleased",
    dx: number,
    buttons: number,
  ) =>
    cdp.send("Input.dispatchMouseEvent", {
      type,
      x: x + dx,
      y,
      button: "left",
      buttons,
      clickCount: 1,
      modifiers: 8, // Shift: no snapping
      pointerType: "pen",
      force: pressure,
    });
  await send("mouseMoved", 0, 0);
  await send("mousePressed", 0, 1);
  for (let i = 1; i <= 8; i++) await send("mouseMoved", i * 10, 1);
  await send("mouseReleased", 80, 0);
  return page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const w = (window as any).__mnwd;
    const r = w.renderer;
    const upp = r.frameOf(
      r.getViewports().find((v: { kind: string }) => v.kind === "front"),
    ).unitsPerPx;
    const m = w.session.store.current();
    const shelf = Object.values(m.instances).find(
      (i) => (i as { name: string }).name === "Shelf",
    ) as { id: string };
    const x = w.boxOf(shelf.id).min[0];
    w.session.store.undo();
    return { moved: x - w.boxOf(shelf.id).min[0], px: 80 * upp };
  });
}

test("with pressure fine control on, a light pen drag moves a quarter as far [INPUT-20]", async ({
  page,
}) => {
  const firm = await penDrag(page, 0.9);
  expect(firm.moved).toBeCloseTo(firm.px, 1);
  await page.evaluate(() =>
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    (window as any).__mnwd.session.prefs.update((d: { pressureFine: boolean }) => {
      d.pressureFine = true;
    }),
  );
  const light = await penDrag(page, 0.1);
  expect(light.moved).toBeCloseTo(light.px / 4, 1);
  const half = await penDrag(page, 0.5);
  expect(half.moved).toBeCloseTo(half.px * 0.625, 1);
});

test("the ExpressKey card is under Help [INPUT-17]", async ({ page }) => {
  await page.getByRole("menuitem", { name: "Help", exact: true }).click();
  await page.getByRole("menuitem", { name: "ExpressKey card" }).click();
  const d = page.getByRole("dialog", { name: "ExpressKey card" });
  await expect(d.getByRole("heading", { name: "Keyboard beside the tablet" })).toBeVisible();
  await expect(d.getByRole("heading", { name: "Pen only" })).toBeVisible();
  await expect(d.getByRole("listitem")).toHaveCount(8);
  await d.getByRole("button", { name: "Close" }).click();
});
