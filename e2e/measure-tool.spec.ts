import { expect, type Page, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

async function frontPoint(page: Page, p: [number, number, number]) {
  const canvas = await page.locator(".viewport-canvas").boundingBox();
  const s = await page.evaluate((p) => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const r = (window as any).__mnwd.renderer;
    const vp = r.getViewports().find((v: { kind: string }) => v.kind === "front");
    return r.toScreen(vp, new r.world.position.constructor(...p));
  }, p);
  return { x: (canvas?.x ?? 0) + s.x, y: (canvas?.y ?? 0) + s.y };
}

test("measure between two corners; Esc clears; nothing changes [DIM-14]", async ({ page }) => {
  await page.goto("/?demo=table&e2e");
  await page.waitForFunction(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    return ((window as any).__mnwd?.scene?.objects.size ?? 0) === 8;
  });
  await page.getByRole("button", { name: "Measure", exact: true }).click();
  await expect(page.locator(".status-prompt")).toContainText("Click the first point");
  // The front legs' outside bottom corners, a little off so snapping has to find them.
  const a = await frontPoint(page, [0, 0, 0]);
  const b = await frontPoint(page, [20, 0, 0]);
  await page.mouse.move(a.x + 3, a.y - 2);
  await page.mouse.click(a.x + 3, a.y - 2);
  await page.mouse.move(b.x - 3, b.y - 2, { steps: 4 });
  await expect(page.locator(".status-prompt")).toContainText("click the second point");
  await page.mouse.click(b.x - 3, b.y - 2);
  await expect(page.locator(".status-prompt")).toContainText("20 (ΔX 20, ΔY 0, ΔZ 0)");
  await expect(page.locator('.viewport-frame[data-view="front"] .measure')).toHaveAttribute(
    "data-measure",
    "20",
  );
  // Up the right leg's outside corner, to the top's underside.
  const c = await frontPoint(page, [20, 0, 0]);
  const d = await frontPoint(page, [20, 0, 27.25]);
  await page.mouse.move(c.x, c.y);
  await page.mouse.click(c.x, c.y);
  await page.mouse.move(d.x, d.y, { steps: 3 });
  await page.mouse.click(d.x, d.y);
  await expect(page.locator(".status-prompt")).toContainText("27 1/4 (ΔX 0, ΔY 0, ΔZ 27 1/4)");
  await page.locator(".viewport-canvas").hover();
  await page.keyboard.press("Escape");
  await expect(page.locator(".viewport-overlay g.measure")).toHaveCount(0);
  const history = await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    return (window as any).__mnwd.session.store.history().labels.length;
  });
  expect(history).toBe(0);
});
