import { expect, type Page, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

const tree = (page: Page) => page.locator(".parts-tree");
const nameButton = (page: Page, name: string) =>
  tree(page).locator(".tree-name", { hasText: new RegExp(`^[A-Z0-9]*${name}$`) });
const menu = async (page: Page, top: string, item: RegExp) => {
  await page.getByRole("menuitem", { name: top, exact: true }).click();
  await page.getByRole("menuitem", { name: item }).click();
};
const count = (page: Page) =>
  page.evaluate(
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    () => Object.keys((window as any).__mnwd.session.store.current().instances).length,
  );

test("a linear array previews while typing; OK keeps it as one undo step [DUP-05]", async ({
  page,
}) => {
  await page.goto("/?demo=table&e2e");
  await nameButton(page, "Shelf").click();
  await menu(page, "Edit", /Linear array/);
  const d = page.getByRole("dialog", { name: "Linear array" });
  await d.getByRole("textbox", { name: "Count, with the original" }).fill("4");
  await d.getByRole("textbox", { name: "Z", exact: true }).fill("3");
  // The copies are already in the model while the dialog is open.
  await expect.poll(() => count(page)).toBe(11);
  await d.getByRole("textbox", { name: "Count, with the original" }).fill("1");
  await expect(d.getByRole("alert")).toHaveText("A whole number, 2 or more");
  await d.getByRole("textbox", { name: "Count, with the original" }).fill("3");
  await d.getByRole("checkbox", { name: "Spread over the distance" }).check();
  await expect.poll(() => count(page)).toBe(10);
  await d.getByRole("button", { name: "OK" }).click();
  await expect(d).toBeHidden();
  await expect(page.getByText("2 parts selected")).toBeVisible();
  await expect(nameButton(page, "Shelf 3")).toBeVisible();
  await page.keyboard.press("Control+z");
  await expect.poll(() => count(page)).toBe(8);
});

test("a polar array around Z; Cancel takes the preview away [DUP-06]", async ({ page }) => {
  await page.goto("/?demo=table&e2e");
  await nameButton(page, "Leg 1").click();
  await menu(page, "Edit", /Polar array/);
  const d = page.getByRole("dialog", { name: "Polar array" });
  await d.getByRole("textbox", { name: "Center X" }).fill("10");
  await d.getByRole("textbox", { name: "Center Y" }).fill("10");
  await expect.poll(() => count(page)).toBe(13);
  await d.getByRole("button", { name: "Cancel" }).click();
  await expect.poll(() => count(page)).toBe(8);
  await menu(page, "Edit", /Polar array/);
  await d.getByRole("textbox", { name: "Count, with the original" }).fill("3");
  await d.getByRole("textbox", { name: "Angle (360: a full turn)" }).fill("90");
  await d.getByRole("button", { name: "OK" }).click();
  await expect.poll(() => count(page)).toBe(10);
});
