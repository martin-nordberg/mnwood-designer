import { expect, test } from "@playwright/test";

test("rough lumber: rough sizes, board feet by species, sheet goods; a part's own rough stock [OUT-12, OUT-13, PART-14]", async ({
  page,
}) => {
  await page.goto("/?e2e&demo=table&select=Top");
  // biome-ignore lint/suspicious/noExplicitAny: test hook
  await page.waitForFunction(() => ((window as any).__mnwd?.scene?.objects.size ?? 0) > 0);
  await page.getByRole("menuitem", { name: "Tools" }).click();
  await page.getByRole("menuitem", { name: "Rough lumber…" }).click();
  const dlg = page.getByRole("dialog", { name: "Rough lumber" });
  const leg = dlg.locator(".rough-table tr", { hasText: "Leg" });
  await expect(leg).toContainText("8/4");
  await expect(leg).toContainText("31 1/4 × 2 1/4");
  await expect(leg).toContainText("3.91"); // 4 × 2 × 2 1/4 × 31 1/4 / 144
  // 4/4 cherry: top 1 × 18 1/2 × 26 + aprons 2 × 4 1/2 × 20 1/2 → 4.62; total 8.53, 10.23 with waste.
  await expect(dlg.locator('[data-species="Cherry 4/4"]')).toContainText("4.62");
  await expect(dlg.locator('[data-species="total"]')).toContainText("8.53");
  await expect(dlg.locator('[data-species="total"]')).toContainText("10.23");
  await expect(dlg.locator(".rough-sheets tbody tr")).toHaveCount(1);
  await expect(dlg.locator(".rough-sheets tbody tr")).toContainText("1.43");
  await dlg.getByRole("button", { name: "Close" }).click();

  // The top as 5/4 stock.
  const props = page.getByRole("complementary", { name: "Properties" });
  await props.getByRole("combobox", { name: "Rough thickness" }).selectOption("1.25");
  await page.getByRole("menuitem", { name: "Tools" }).click();
  await page.getByRole("menuitem", { name: "Rough lumber…" }).click();
  await expect(dlg.locator(".rough-table tr", { hasText: "Top" })).toContainText("5/4");
  await expect(dlg.locator('[data-species="Cherry 5/4"]')).toContainText("4.18"); // 1.25 × 18.5 × 26 / 144
});
