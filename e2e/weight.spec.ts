import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

test("estimated weight: the piece, a part, the cut list [MAT-11]", async ({ page }) => {
  await page.goto("/?template=end-table&e2e");
  await page.waitForFunction(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const s = (window as any).__mnwd?.session;
    return s && Object.keys(s.store.current().instances).length > 0;
  });
  const props = page.locator(".shell-right");
  // Nothing selected: the model's properties.
  await expect(props.getByText(/^about \d+(\.\d)? lb$/)).toBeVisible();
  await page.locator(".parts-tree").getByRole("button", { name: "Top", exact: true }).click();
  await expect(props.getByText(/^about \d+(\.\d)? lb$/)).toBeVisible();
  await page.getByRole("menuitem", { name: "Tools", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Cut list/ }).click();
  await expect(page.locator(".cutlist-summary")).toContainText(/weighs about \d+(\.\d)? lb/);
});
