import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

test("status bar shows the tool, selection count and unsaved state [UI-05]", async ({ page }) => {
  await page.goto("/?demo=table");
  const status = page.locator(".shell-status");
  await expect(status.locator(".status-tool")).toHaveText("Select");
  await page
    .getByRole("list", { name: "Parts" })
    .getByRole("button", { name: "Top", exact: true })
    .click();
  await expect(status).toContainText("1 selected");
  await page.getByRole("button", { name: "Hide Top" }).click();
  await expect(status).toContainText("Unsaved");
  await page.getByRole("button", { name: "Cylinder" }).click();
  await expect(status.locator(".status-tool")).toHaveText("Create cylinder");
});

test("the problems drawer has a count badge and opens from its tab [UI-04]", async ({ page }) => {
  await page.goto("/?demo=table");
  const tab = page.locator(".drawer-tab");
  await expect(tab.locator(".badge")).toHaveText("0");
  await tab.click();
  await expect(page.getByText("No problems found.")).toBeVisible();
});

test("Help shows the shortcut reference in a modal dialog that Escape closes [LIB-03]", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("menuitem", { name: "Help" }).click();
  await page.getByRole("menuitem", { name: "Shortcuts and pen reference" }).click();
  const dialog = page.getByRole("dialog", { name: "Shortcuts and pen reference" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Upper switch or middle button: drag")).toBeVisible();
  // The keys come from the commands themselves: tools and grouping included.
  await expect(dialog.getByRole("heading", { name: "Tools" })).toBeVisible();
  await expect(dialog.getByRole("row", { name: "Ctrl+Shift+G Ungroup" })).toBeVisible();
  await expect(dialog.getByRole("row", { name: "Ctrl+Y or Ctrl+Shift+Z Redo" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("a refused edit shows a toast", async ({ page }) => {
  await page.goto("/?demo=table&select=Top");
  const name = page.getByRole("combobox", { name: "Part name" });
  await name.fill("");
  await name.press("Enter");
  await expect(page.getByRole("alert")).toHaveText(/A part needs a name/);
});
