import { expect, type Page, test } from "@playwright/test";

// The parts tree's context menu, and no browser menu outside text fields [UI-01, INPUT-06,
// INPUT-14].

test.use({ viewport: { width: 1400, height: 900 } });

const model = (page: Page) =>
  page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const w = (window as any).__mnwd.session;
    const m = w.store.current();
    return {
      joints: Object.keys(m.joints).length,
      shaping: Object.values(m.definitions).reduce(
        (n: number, d) => n + (d as { shaping: unknown[] }).shaping.length,
        0,
      ),
      hidden: Object.values(m.instances)
        .filter((i) => !(i as { visible: boolean }).visible)
        .map((i) => (i as { name: string }).name),
      selected: w.selection.items().map((s: { kind: string }) => s.kind),
    };
  });

const menu = (page: Page) => page.getByRole("menu", { name: "Context menu" });
const tree = (page: Page) => page.locator(".parts-tree");

test.beforeEach(async ({ page }) => {
  await page.goto("/?template=end-table&e2e");
  await page.waitForFunction(
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    () => Object.keys((window as any).__mnwd?.session.store.current().instances ?? {}).length > 4,
  );
});

test("a part row: right click selects it and offers its actions", async ({ page }) => {
  const row = tree(page).locator('[data-item="inst"]').first();
  const name = (await row.locator(".tree-name").textContent())?.trim() ?? "";
  await row.locator(".tree-name").click({ button: "right" });
  await expect(menu(page)).toBeVisible();
  await expect(row).toHaveClass(/selected/);
  for (const item of ["Rename", "Zoom to selection", "Delete", "Hide", "Isolate"])
    await expect(menu(page).getByRole("menuitem", { name: new RegExp(`^${item}`) })).toBeVisible();
  await menu(page).getByRole("menuitem", { name: /^Hide/ }).click();
  await expect(menu(page)).toHaveCount(0);
  expect((await model(page)).hidden.length).toBe(1);
  // Hidden: the same item shows it again.
  await row.locator(".tree-name").click({ button: "right" });
  await menu(page).getByRole("menuitem", { name: /^Show/ }).click();
  expect((await model(page)).hidden).toEqual([]);
  // Rename opens the row's name field.
  await row.locator(".tree-name").click({ button: "right" });
  await menu(page)
    .getByRole("menuitem", { name: /^Rename/ })
    .click();
  const field = tree(page).getByRole("textbox", { name: "Rename part" });
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(name.replace(/^[A-Z]+(?=[A-Z][a-z])/, ""));
  await page.keyboard.press("Escape");
});

test("a joint row: Delete joint removes it and keeps the parts; undo brings it back", async ({
  page,
}) => {
  await tree(page).locator("button.tree-caret:not([disabled])").first().click();
  const joint = tree(page).locator('[data-item="joint"]').first();
  const before = await model(page);
  await joint.click({ button: "right" });
  await expect(menu(page).getByRole("menuitem", { name: /^Zoom to joint/ })).toBeVisible();
  expect((await model(page)).selected).toEqual(["joint"]);
  await menu(page)
    .getByRole("menuitem", { name: /^Delete joint/ })
    .click();
  expect((await model(page)).joints).toBe(before.joints - 1);
  await page.keyboard.press("Control+z");
  expect((await model(page)).joints).toBe(before.joints);
  // The Delete key does it too, with a joint picked in the tree.
  await tree(page).locator('[data-item="joint"]').first().click();
  await page.keyboard.press("Delete");
  expect((await model(page)).joints).toBe(before.joints - 1);
});

test("a shaping row: Delete removes the shaping, not the part", async ({ page }) => {
  const carets = tree(page).locator("button.tree-caret:not([disabled])");
  const n = await carets.count();
  for (let i = 0; i < n; i++) await carets.nth(i).click();
  const op = tree(page).locator('[data-item="shaping"]').first();
  await expect(op).toBeVisible();
  const before = await model(page);
  await op.click({ button: "right" });
  await menu(page)
    .getByRole("menuitem", { name: /^Delete/ })
    .click();
  const after = await model(page);
  expect(after.shaping).toBeLessThan(before.shaping);
  expect(after.joints).toBe(before.joints);
});

test("empty space: expand and collapse every row", async ({ page }) => {
  // The pane's header is outside every row.
  const head = tree(page).locator(".tree-head");
  await head.click({ button: "right" });
  await menu(page)
    .getByRole("menuitem", { name: /^Expand all/ })
    .click();
  await expect(tree(page).locator('[data-item="joint"]').first()).toBeVisible();
  await head.click({ button: "right" });
  await menu(page)
    .getByRole("menuitem", { name: /^Collapse all/ })
    .click();
  await expect(tree(page).locator('[data-item="joint"]')).toHaveCount(0);
});

test("a pen held still on a row opens the menu, and its release doesn't click", async ({
  page,
}) => {
  const row = tree(page).locator('[data-item="inst"]').nth(1);
  const b = await row.locator(".tree-name").boundingBox();
  if (!b) throw new Error("no row");
  const cdp = await page.context().newCDPSession(page);
  const send = (type: "mouseMoved" | "mousePressed" | "mouseReleased", buttons: number) =>
    cdp.send("Input.dispatchMouseEvent", {
      type,
      x: b.x + 20,
      y: b.y + b.height / 2,
      button: "left",
      buttons,
      clickCount: 1,
      pointerType: "pen",
      force: 0.5,
    });
  await send("mouseMoved", 0);
  await send("mousePressed", 1);
  await expect(menu(page)).toBeVisible();
  await send("mouseReleased", 0);
  await expect(menu(page)).toBeVisible();
  await expect(row).toHaveClass(/selected/);
});

test("no browser menu outside text fields; text fields keep theirs", async ({ page }) => {
  // dispatchEvent returns false when a listener prevented the default (the browser's menu).
  const allowed = (selector: string) =>
    page.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (!el) throw new Error(`no ${sel}`);
      return el.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 }),
      );
    }, selector);
  expect(await allowed('.props[data-context="model"]')).toBe(false);
  expect(await allowed(".shell-menubar")).toBe(false);
  expect(await allowed(".shell-toolbar")).toBe(false);
  expect(await allowed(".shell-status")).toBe(false);
  expect(await allowed('.props[data-context="model"] input:not([type=checkbox])')).toBe(true);
  await expect(menu(page)).toHaveCount(0);
});
