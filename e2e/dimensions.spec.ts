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
