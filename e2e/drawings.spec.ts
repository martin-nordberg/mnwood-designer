import { expect, type Page, test } from "@playwright/test";

test.use({ viewport: { width: 1600, height: 1000 } });

const sheets = (page: Page) =>
  page.evaluate(
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    () => (window as any).__mnwd.session.store.model().sheets,
  );

test("drawings: default sheets with line work, title block and parts table; edit and reset [OUT-01, OUT-02]", async ({
  page,
}) => {
  await page.goto("/?e2e&demo=table");
  // biome-ignore lint/suspicious/noExplicitAny: test hook
  await page.waitForFunction(() => ((window as any).__mnwd?.scene?.objects.size ?? 0) > 0);
  await page.getByRole("menuitem", { name: "Tools" }).click();
  await page.getByRole("menuitem", { name: "Drawings…" }).click();
  const dlg = page.getByRole("dialog", { name: "Drawings" });
  const svg = dlg.locator("svg.sheet-svg");
  await expect(svg).toHaveAttribute("viewBox", "0 0 11 8.5");
  // Line work arrives from the worker: visible and hidden lines.
  await expect
    .poll(
      async () => (await svg.locator("path.visible-lines").first().getAttribute("d"))?.length ?? 0,
    )
    .toBeGreaterThan(50);
  await expect(svg.locator("[data-title=Project]")).toHaveText("Side table");
  await expect(svg.locator("[data-title=Sheet]")).toContainText("Overall (1 of");
  await expect(svg.locator(".parts-table")).toContainText("Leg");
  expect(await sheets(page)).toBeNull();

  // Drag the front view: the sheets are stored in the model.
  const front = svg.locator('[data-view="overall-front"] .sheet-view-hit');
  const b = await front.boundingBox();
  if (!b) throw new Error("no front view");
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 + 40, b.y + b.height / 2 - 20, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await sheets(page))?.length ?? 0).toBeGreaterThan(0);
  await expect(dlg.getByRole("combobox", { name: "View direction" })).toHaveValue("front");

  // Paper and title block.
  await dlg.getByRole("combobox", { name: "Paper" }).selectOption("tabloid");
  await expect(svg).toHaveAttribute("viewBox", "0 0 17 11");
  await dlg.getByRole("textbox", { name: "Title block Drawn by" }).fill("MN");
  await dlg.getByRole("textbox", { name: "Title block Drawn by" }).press("Tab");
  await expect(svg.locator('[data-title="Drawn by"]')).toHaveText("MN");

  // Add a sheet and a view; then reset to the defaults.
  await dlg.getByRole("button", { name: "Add sheet" }).click();
  await dlg.getByRole("button", { name: "Add view" }).click();
  await expect(dlg.locator("svg.sheet-svg .sheet-view")).toHaveCount(1);
  await dlg.getByRole("button", { name: "Reset to defaults" }).click();
  await expect.poll(() => sheets(page)).toBeNull();
  await expect(dlg.getByRole("button", { name: /^1\. Overall/ })).toBeVisible();
});
