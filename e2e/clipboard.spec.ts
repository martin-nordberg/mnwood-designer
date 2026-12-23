import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

const count = (page: import("@playwright/test").Page) =>
  page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    return Object.keys((window as any).__mnwd.session.store.current().instances).length;
  });

test.beforeEach(async ({ page }) => {
  await page.goto("/?demo=table&e2e&select=Shelf");
  await page.waitForFunction(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    return ((window as any).__mnwd?.scene?.objects.size ?? 0) === 8;
  });
});

test("Ctrl+C / Ctrl+V pastes a copy in place with a new name, selected [SEL-21]", async ({
  page,
}) => {
  await page.locator(".viewport-canvas").hover({ position: { x: 5, y: 5 } });
  await page.keyboard.press("Control+c");
  await page.keyboard.press("Control+v");
  await expect.poll(() => count(page)).toBe(9);
  // Exactly one paste: the clipboard event cancels the fallback.
  await page.waitForTimeout(300);
  expect(await count(page)).toBe(9);
  await expect(
    page.locator(".shell-right").getByRole("combobox", { name: "Part name" }),
  ).toHaveValue("Shelf 1");
  // Undo removes the paste in one step.
  await page.keyboard.press("Control+z");
  await expect.poll(() => count(page)).toBe(8);
});

test("Delete removes the selection; Ctrl+X then Ctrl+V brings it back; locked parts stay [SEL-21, SEL-22]", async ({
  page,
}) => {
  await page.locator(".viewport-canvas").hover({ position: { x: 5, y: 5 } });
  await page.keyboard.press("Delete");
  await expect.poll(() => count(page)).toBe(7);
  await expect(page.locator(".tree-name", { hasText: "Shelf" })).toHaveCount(0);
  // Cut the top, paste it back.
  await page.locator(".tree-name", { hasText: "Top" }).click();
  await page.locator(".viewport-canvas").hover({ position: { x: 5, y: 5 } });
  await page.keyboard.press("Control+x");
  await expect.poll(() => count(page)).toBe(6);
  await page.keyboard.press("Control+v");
  await expect.poll(() => count(page)).toBe(7);
  await expect(page.locator(".tree-name", { hasText: "Top" })).toHaveCount(1);
  // A locked part refuses to be deleted, with a message.
  await page.getByRole("button", { name: "Lock Top" }).click();
  await page.locator(".tree-name", { hasText: "Top" }).click();
  await page.locator(".viewport-canvas").hover({ position: { x: 5, y: 5 } });
  await page.keyboard.press("Delete");
  await expect(page.getByText("Top is locked.")).toBeVisible();
  expect(await count(page)).toBe(7);
});

test("Paste at cursor from the context menu puts the copy's corner at the pointer", async ({
  page,
}) => {
  await page.locator(".viewport-canvas").hover({ position: { x: 5, y: 5 } });
  await page.keyboard.press("Control+c");
  // Right-click on empty space in the Front view, well right of the table.
  const canvas = await page.locator(".viewport-canvas").boundingBox();
  const s = await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const r = (window as any).__mnwd.renderer;
    const vp = r.getViewports().find((v: { kind: string }) => v.kind === "front");
    return r.toScreen(vp, new r.world.position.constructor(25, 0, 10));
  });
  await page.mouse.move((canvas?.x ?? 0) + s.x, (canvas?.y ?? 0) + s.y);
  await page.mouse.click((canvas?.x ?? 0) + s.x, (canvas?.y ?? 0) + s.y, { button: "right" });
  await page
    .getByRole("menu", { name: "Context menu" })
    .getByRole("menuitem", { name: "Paste at cursor" })
    .click();
  await expect.poll(() => count(page)).toBe(9);
  const box = await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const w = (window as any).__mnwd;
    return w.boxOf(w.session.selection.instances()[0]);
  });
  expect(box.min[0]).toBeCloseTo(25, 0);
  expect(box.min[2]).toBeCloseTo(10, 0);
});
