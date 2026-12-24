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

test("drawings: auto dimensions, manual dimensions and notes [DIM-11, DIM-12]", async ({
  page,
}) => {
  await page.goto("/?e2e&demo=table");
  // biome-ignore lint/suspicious/noExplicitAny: test hook
  await page.waitForFunction(() => ((window as any).__mnwd?.scene?.objects.size ?? 0) > 0);
  await page.getByRole("menuitem", { name: "Tools" }).click();
  await page.getByRole("menuitem", { name: "Drawings…" }).click();
  const dlg = page.getByRole("dialog", { name: "Drawings" });
  const svg = dlg.locator("svg.sheet-svg");
  await expect
    .poll(
      async () => (await svg.locator("path.visible-lines").first().getAttribute("d"))?.length ?? 0,
    )
    .toBeGreaterThan(50);
  const frontDims = svg.locator('[data-dims="overall-front"] .sheet-dim');
  const count = await frontDims.count();
  expect(count).toBeGreaterThan(2);
  await expect(svg.locator('[data-dims="overall-iso"] .sheet-dim')).toHaveCount(0);

  // Delete an auto dimension, then restore them.
  await frontDims.first().locator("text").click();
  await page.keyboard.press("Delete");
  await expect(frontDims).toHaveCount(count - 1);
  await svg
    .locator('[data-view="overall-front"] .sheet-view-hit')
    .click({ position: { x: 5, y: 5 } });
  await dlg.getByRole("button", { name: "Restore auto dimensions" }).click();
  await expect(frontDims).toHaveCount(count);

  // A note, with text and a leader.
  await dlg.getByRole("button", { name: "Note", exact: true }).click();
  const area = await svg.boundingBox();
  if (!area) throw new Error("no sheet");
  await page.mouse.click(area.x + area.width * 0.12, area.y + area.height * 0.9);
  await expect(svg.locator(".sheet-note")).toHaveCount(1);
  await dlg.getByRole("textbox", { name: "Note text" }).fill("Ease all edges");
  await dlg.getByRole("textbox", { name: "Note text" }).press("Tab");
  await expect(svg.locator(".sheet-note text")).toHaveText("Ease all edges");
  await dlg.getByRole("checkbox", { name: "Leader" }).check();
  await expect(svg.locator(".note-leader")).toHaveCount(1);

  // A manual dimension across the front view's box: two clicks, snapped to line ends.
  await dlg.getByRole("button", { name: "Dimension", exact: true }).click();
  const fb = await svg.locator('[data-view="overall-front"] .sheet-view-hit').boundingBox();
  if (!fb) throw new Error("no front view");
  await page.mouse.click(fb.x + 3, fb.y + fb.height - 3);
  await expect(dlg.getByText("Click the second point in the same view.")).toBeVisible();
  await page.mouse.click(fb.x + fb.width - 3, fb.y + 3);
  const manual = svg.locator(".sheet-dim[data-dim^=d]");
  await expect(manual).toHaveCount(1);
  // The table is 20 wide at the legs (the front view's width without the top's overhang).
  const label = await manual.locator("text").textContent();
  expect(label).toMatch(/^\d/);
  const stored = await page.evaluate(
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    () =>
      (window as any).__mnwd.session.store.model().sheets[0].annotations.map((a: any) => a.kind),
  );
  expect(stored).toEqual(["note", "dim"]);
  await page.screenshot({
    path: "/tmp/claude-1000/s/984061359251/scratchpad/shots/drawings-dims.png",
  });
});

test("drawings: print sheets at their paper size, and a view at 1:1 over several pages [OUT-04, OUT-05]", async ({
  page,
}) => {
  await page.goto("/?e2e&demo=table");
  // biome-ignore lint/suspicious/noExplicitAny: test hook
  await page.waitForFunction(() => ((window as any).__mnwd?.scene?.objects.size ?? 0) > 0);
  await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    (window as any).__printed = 0;
    window.print = () => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook
      (window as any).__printed++;
    };
  });
  await page.getByRole("menuitem", { name: "Tools" }).click();
  await page.getByRole("menuitem", { name: "Drawings…" }).click();
  const dlg = page.getByRole("dialog", { name: "Drawings" });
  const root = page.locator("#print-root");

  await dlg.getByRole("button", { name: "Print sheet…" }).click();
  await expect(root.locator(".print-page")).toHaveCount(1);
  const sheet = root.locator("svg.sheet-svg");
  await expect(sheet).toHaveAttribute("width", "11in");
  await expect(sheet).toHaveAttribute("height", "8.5in");
  expect(
    (await sheet.locator("path.visible-lines").first().getAttribute("d"))?.length ?? 0,
  ).toBeGreaterThan(50);
  expect(await page.locator("#print-root-style").textContent()).toContain("size: 11in 8.5in");

  const count = await dlg.locator(".sheet-list li").count();
  await dlg.getByRole("button", { name: "Print all sheets…" }).click();
  await expect(root.locator(".print-page")).toHaveCount(count);
  await expect(root).toHaveCount(1);

  // The front view at 1:1: the table is 22 wide and nearly 29 tall, so several Letter pages.
  // Select the view (dimensions cover parts of it, so dispatch on its hit area directly).
  await dlg
    .locator('[data-view="overall-front"] .sheet-view-hit')
    .dispatchEvent("pointerdown", { button: 0 });
  await page.mouse.up();
  await dlg.getByRole("button", { name: "Print at 1:1…" }).click();
  const tiles = root.locator("svg.template-page");
  await expect.poll(() => tiles.count()).toBeGreaterThan(4);
  await expect(tiles.first()).toHaveAttribute("data-tile", "A1");
  await expect(root.locator(".scale-check")).toHaveCount(1);
  // biome-ignore lint/suspicious/noExplicitAny: test hook
  expect(await page.evaluate(() => (window as any).__printed)).toBe(3);

  // Exploded views [OUT-05]: the slider explodes the view, which then has no dimensions.
  const dims = dlg.locator('[data-dims="overall-front"] .sheet-dim');
  expect(await dims.count()).toBeGreaterThan(0);
  await dlg.getByRole("slider", { name: "View explode" }).fill("0.8");
  await expect(dims).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(
        // biome-ignore lint/suspicious/noExplicitAny: test hook
        () => (window as any).__mnwd.session.store.model().sheets[0].views[0].explode,
      ),
    )
    .toBe(0.8);
});
