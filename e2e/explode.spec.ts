import { expect, type Page, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

/** World z of a part's mesh origin, as drawn. */
const drawnZ = (page: Page, name: string) =>
  page.evaluate((n) => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const w = window as any;
    const model = w.__mnwd.session.store.model();
    const inst = Object.values(model.instances).find((i: any) => i.name === n) as { id: string };
    return w.__mnwd.scene.objects.get(inst.id).mesh.matrix.elements[14] as number;
  }, name);

test("exploded view: E toggles it, the slider sets how far; the model doesn't change [VIEW-06]", async ({
  page,
}) => {
  await page.goto("/?e2e&demo=table&select=Top");
  // biome-ignore lint/suspicious/noExplicitAny: test hook
  await page.waitForFunction(() => ((window as any).__mnwd?.scene?.objects.size ?? 0) > 0);
  await expect(page.locator(".viewport-overlay g.handles").first()).toBeAttached();
  const top0 = await drawnZ(page, "Top");
  const model0 = await page.evaluate(() =>
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    JSON.stringify((window as any).__mnwd.session.store.model()),
  );
  await page.locator(".viewport-canvas").first().hover();
  await page.keyboard.press("e");
  await expect.poll(() => drawnZ(page, "Top")).toBeGreaterThan(top0 + 1);
  const top1 = await drawnZ(page, "Top");
  // Handles and dimensions are drawn from the model: hidden while exploded.
  await expect(page.locator(".viewport-overlay g.handles")).toHaveCount(0);
  // Further apart with the slider.
  const slider = page.getByRole("slider", { name: "Explode amount" });
  await slider.fill("1.5");
  await expect.poll(() => drawnZ(page, "Top")).toBeGreaterThan(top1 + 1);
  expect(
    await page.evaluate(() =>
      // biome-ignore lint/suspicious/noExplicitAny: test hook
      JSON.stringify((window as any).__mnwd.session.store.model()),
    ),
  ).toBe(model0);
  await expect(page.locator(".doc-title")).not.toContainText("•");
  // E again: assembled, handles back.
  await page.keyboard.press("e");
  await expect.poll(() => drawnZ(page, "Top")).toBeCloseTo(top0, 6);
  await expect(slider).toHaveCount(0);
  await expect(page.locator(".viewport-overlay g.handles").first()).toBeAttached();
});
