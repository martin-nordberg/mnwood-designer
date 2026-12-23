import { expect, type Page, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

async function ready(page: Page) {
  await page.waitForFunction(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    return ((window as any).__mnwd?.scene?.objects.size ?? 0) === 8;
  });
}

test("auto dimensions in the standard views only; D hides them all [DIM-01, DIM-02, DIM-06]", async ({
  page,
}) => {
  await page.goto("/?demo=table&e2e");
  await ready(page);
  const front = page.locator('.viewport-frame[data-view="front"] .dimensions');
  const iso = page.locator('.viewport-frame[data-view="iso"] .dimensions');
  await expect(front.locator('[data-dim^="overall:x"] .dim-text')).toHaveText("22");
  await expect(front.locator('[data-dim^="overall:z"] .dim-text')).toHaveText("28");
  await expect(front.locator('[data-dim^="gap:"]').first()).toBeAttached();
  await expect(iso).toHaveCount(0);
  // Live: a size change shows at once [DIM-10].
  await page.locator(".tree-name", { hasText: "Top" }).click();
  const len = page.locator(".shell-right").getByRole("textbox", { name: "Length", exact: true });
  await len.fill("24");
  await len.press("Enter");
  await expect(front.locator('[data-dim^="overall:x"] .dim-text')).toHaveText("24");
  await page.keyboard.press("Escape");
  await page.locator(".viewport-canvas").first().hover();
  await page.keyboard.press("d");
  await expect(page.locator(".dimensions")).toHaveCount(0);
  await page.keyboard.press("d");
  await expect(front).toBeAttached();
});

test("drag a dimension (kept), delete one (stays deleted), restore them [DIM-03, DIM-07, DIM-08]", async ({
  page,
}) => {
  await page.goto("/?demo=table&e2e");
  await ready(page);
  const front = page.locator('.viewport-frame[data-view="front"]');
  const overall = front.locator('[data-dim^="overall:x"]');
  const text = overall.locator(".dim-text");
  const before = await text.boundingBox();
  if (!before) throw new Error("no dimension");
  // Drag the overall width down 30 px.
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2 + 15, {
    steps: 3,
  });
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2 + 30, {
    steps: 3,
  });
  await page.mouse.up();
  const after = await text.boundingBox();
  expect((after?.y ?? 0) - before.y).toBeGreaterThan(25);
  const stored = () =>
    page.evaluate(() => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook
      return (window as any).__mnwd.session.store.current().dimensions.overrides;
    });
  expect(Object.keys(await stored())).toEqual(["overall:x:front"]);
  // Click the overall height and delete it.
  const height = front.locator('[data-dim^="overall:z"] .dim-text');
  const hb = await height.boundingBox();
  if (!hb) throw new Error("no height dimension");
  await page.mouse.click(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await expect(front.locator('[data-dim^="overall:z"]')).toHaveClass(/selected/);
  await page.keyboard.press("Delete");
  await expect(front.locator('[data-dim^="overall:z"]')).toHaveCount(0);
  // Parts weren't touched.
  expect(
    await page.evaluate(() => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook
      return Object.keys((window as any).__mnwd.session.store.current().instances).length;
    }),
  ).toBe(8);
  await page.getByRole("menuitem", { name: "View" }).click();
  await page.getByRole("menuitem", { name: "Restore auto dimensions" }).click();
  await expect(front.locator('[data-dim^="overall:z"]')).toHaveCount(1);
  expect(await stored()).toEqual({});
});
