import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

test.beforeEach(async ({ page }) => {
  await page.goto("/?demo=table");
});

const tree = (page: import("@playwright/test").Page) => page.getByRole("list", { name: "Parts" });

test("lists parts with linked-copy badges; click selects, Ctrl-click toggles, Esc clears [UI-01, SEL-10, DUP-10]", async ({
  page,
}) => {
  const t = tree(page);
  await expect(t.locator(".tree-name")).toHaveCount(8);
  await expect(t.getByText("3 of 4")).toBeVisible();
  await t.getByRole("button", { name: "Leg 3", exact: true }).click();
  await expect(page.locator("[data-context=part]")).toBeVisible();
  // Linked siblings are marked.
  await expect(t.locator(".tree-row.sibling")).toHaveCount(3);
  await t.getByRole("button", { name: "Top", exact: true }).click({ modifiers: ["Control"] });
  await expect(page.locator("[data-context=multi]")).toBeVisible();
  await expect(page.getByText("2 parts selected")).toBeVisible();
  await page.locator("body").press("Escape");
  await expect(page.locator("[data-context=model]")).toBeVisible();
  await page.locator("body").press("Control+a");
  await expect(page.getByText("8 parts selected")).toBeVisible();
});

test("double-click renames; hide, lock and isolate toggle [SEL-22, VIEW-10]", async ({ page }) => {
  const t = tree(page);
  await t.getByRole("button", { name: "Shelf", exact: true }).dblclick();
  const input = t.getByRole("textbox", { name: "Rename part" });
  await input.fill("Lower shelf");
  await input.press("Enter");
  await expect(t.getByRole("button", { name: "Lower shelf", exact: true })).toBeVisible();

  await t.getByRole("button", { name: "Hide Top" }).click();
  await expect(t.getByRole("button", { name: "Show Top" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await t.getByRole("button", { name: "Lock Front apron" }).click();
  await expect(t.getByRole("button", { name: "Unlock Front apron" })).toBeVisible();

  await t.getByRole("button", { name: "Isolate Lower shelf" }).click();
  await expect(page.getByText("Showing 1 of 8")).toBeVisible();
  await page.getByRole("button", { name: "Show all" }).click();
  await expect(page.getByText("Showing 1 of 8")).toHaveCount(0);

  // Each toggle is one undo step: undo the lock, the hide and the rename.
  for (let i = 0; i < 3; i++) await page.locator("body").press("Control+z");
  await expect(t.getByRole("button", { name: "Shelf", exact: true })).toBeVisible();
  await expect(t.getByRole("button", { name: "Hide Top" })).toBeVisible();
});

test("arrow keys move between parts", async ({ page }) => {
  const t = tree(page);
  await t.getByRole("button", { name: "Leg 1", exact: true }).focus();
  await page.keyboard.press("ArrowDown");
  await expect(t.getByRole("button", { name: "Front apron", exact: true })).toBeFocused();
});
