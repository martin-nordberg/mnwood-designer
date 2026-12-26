import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 900 } });

test("menus open by click, switch on hover, navigate by keyboard and close on Escape", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("menuitem", { name: "File" }).click();
  await expect(page.getByRole("menu", { name: "File" })).toBeVisible();
  await page.getByRole("menuitem", { name: "View", exact: true }).hover();
  await expect(page.getByRole("menu", { name: "View" })).toBeVisible();
  await expect(page.getByRole("menu", { name: "File" })).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("menu", { name: "Insert" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
});

test("menu toggles and layout choices drive the shell", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("menuitem", { name: "View", exact: true }).click();
  await page.getByRole("menuitemcheckbox", { name: "Parts pane" }).click();
  await expect(page.locator(".shell-left")).toHaveClass(/closed/);
  await page.getByRole("button", { name: "One view" }).click();
  await expect(page.getByRole("button", { name: "One view" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("button", { name: "Four views" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});

test("toolbar buttons are pen-sized with tooltips, and create offers stock sizes", async ({
  page,
}) => {
  await page.goto("/");
  const buttons = page.locator(".tb-button");
  const n = await buttons.count();
  expect(n).toBeGreaterThan(20);
  for (let i = 0; i < n; i++) {
    const b = buttons.nth(i);
    const box = await b.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(32);
    expect(box?.width).toBeGreaterThanOrEqual(32);
    expect(await b.getAttribute("title")).toBeTruthy();
  }
  await expect(page.getByRole("button", { name: "Zoom to fit" })).toHaveAttribute(
    "title",
    "Zoom to fit (Z)",
  );
  // Standard views are picked in each viewport, not on the toolbar [VIEW-02].
  await expect(page.locator(".toolbar").getByRole("button", { name: "Front" })).toHaveCount(0);
  await page.getByRole("button", { name: "Cylinder" }).click();
  const stock = page.getByRole("combobox", { name: "Stock diameter" });
  await expect(stock).toBeVisible();
  await expect(stock.locator("option:checked")).toHaveText('3/8"');
  await page.getByRole("button", { name: "Board" }).click();
  await expect(
    page.getByRole("combobox", { name: "Stock thickness" }).locator("option"),
  ).toHaveCount(9); // stock sizes and "Other…"
});
