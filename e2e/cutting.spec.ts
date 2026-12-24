import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

test("cutting diagrams: what's short, add it as stock, edit and undo [OUT-10]", async ({
  page,
}) => {
  await page.goto("/?demo=table&e2e");
  await page.waitForFunction(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    return ((window as any).__mnwd?.scene?.objects.size ?? 0) === 8;
  });
  await page.getByRole("menuitem", { name: "Tools", exact: true }).click();
  await page.getByRole("menuitem", { name: /Stock and cutting diagrams/ }).click();
  const d = page.getByRole("dialog", { name: "Stock and cutting diagrams" });
  // No stock yet: everything is short.
  await expect(d.locator(".cd-figure")).toHaveCount(0);
  await expect(d.locator(".cd-short tbody tr").first()).toBeVisible();
  await d.getByRole("button", { name: "Add what's needed" }).click();
  await expect(d.locator(".cd-short")).toHaveCount(0);
  const figures = await d.locator(".cd-figure").count();
  expect(figures).toBeGreaterThan(0);
  await expect(d.locator(".cd-figure svg").first()).toContainText("% used");
  // One board fewer: something is short again.
  const count = d.getByRole("spinbutton", { name: "Board 1 count" });
  const n = Number(await count.inputValue());
  await count.fill(String(n - 1));
  await count.press("Enter");
  await expect(d.locator(".cd-short tbody tr").first()).toBeVisible();
  // Undo twice: back to no stock.
  await d.getByRole("button", { name: "Close" }).click();
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  const boards = await page.evaluate(
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    () => (window as any).__mnwd.session.store.current().stock.boards.length,
  );
  expect(boards).toBe(0);
});
