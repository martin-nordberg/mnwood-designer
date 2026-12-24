import { expect, type Page, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

const menu = async (page: Page, top: string, item: RegExp) => {
  await page.getByRole("menuitem", { name: top, exact: true }).click();
  await page.getByRole("menuitem", { name: item }).click();
};

test("insert a pull from the catalog; it's in the hardware list, not the cut list [HW-01, HW-03]", async ({
  page,
}) => {
  await page.goto("/?demo=table&e2e");
  await menu(page, "Insert", /^Hardware/);
  const d = page.getByRole("dialog", { name: "Insert hardware" });
  await d.getByRole("combobox", { name: "Kind" }).selectOption({ label: "Pulls and knobs" });
  await d.getByRole("combobox", { name: "Item" }).selectOption({ label: "Bar pull" });
  await d.getByRole("combobox", { name: "Size" }).selectOption({ label: "5″ (128 mm) centers" });
  await d.getByRole("button", { name: "Insert" }).click();
  await expect(d).toBeHidden();
  await expect(page.getByText("Bar pull").first()).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Hardware size" })).toHaveValue("128 mm centers");
  await menu(page, "Tools", /^Hardware list/);
  const list = page.getByRole("dialog", { name: "Hardware list" });
  await expect(list.locator("tbody tr")).toHaveCount(1);
  await expect(list.locator("tbody tr").first()).toContainText("5″ (128 mm) centers");
  await list.getByRole("button", { name: "Close" }).click();
  await menu(page, "Tools", /^Cut list/);
  await expect(page.getByRole("dialog", { name: "Cut list" })).not.toContainText("Bar pull");
});
