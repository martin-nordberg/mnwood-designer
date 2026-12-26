import { expect, type Page, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

interface ViewState {
  shared: { center: number[]; unitsPerPx: number };
  views: { kind: string; unitsPerPx: number; q: number[] }[];
}
const state = (page: Page) =>
  page.evaluate(() =>
    (
      window as unknown as { __mnwd: { renderer: { viewState(): unknown } } }
    ).__mnwd.renderer.viewState(),
  ) as Promise<ViewState>;

const frames = (page: Page) => page.locator(".viewport-frame");

/** Right-click viewport `n`'s view cube and pick `item` from its menu. */
async function viewMenu(page: Page, n: number, item: string) {
  await frames(page).nth(n).locator(".view-cube .view-cube-face").last().click({ button: "right" });
  await page
    .getByRole("menu", { name: "Context menu" })
    .getByRole("menuitem", { name: new RegExp(`^${item}( |$)`) })
    .click();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/?demo=table&e2e");
  await expect(frames(page)).toHaveCount(4);
});

test("quad layout is Top / Iso / Front / Right, and layouts switch [UI-06]", async ({ page }) => {
  expect(
    await frames(page).evaluateAll((els) => els.map((e) => e.getAttribute("data-view"))),
  ).toEqual(["top", "iso", "front", "right"]);
  await page.getByRole("button", { name: "Two views" }).click();
  await expect(frames(page)).toHaveCount(2);
  await page.getByRole("button", { name: "One view" }).click();
  await expect(frames(page)).toHaveCount(1);
  await expect(frames(page).first()).toHaveAttribute("data-view", "front");
});

test("standard views share one drafting frame; iso keeps its own [UI-12]", async ({ page }) => {
  const before = await state(page);
  const front = await frames(page).nth(2).boundingBox();
  if (!front) throw new Error("no front view");
  const x = front.x + front.width / 2;
  const y = front.y + front.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(x + 60, y, { steps: 4 });
  await page.mouse.up({ button: "middle" });
  const after = await state(page);
  // Panning Front right moves the shared center along −X; Top shares it.
  expect((after.shared.center[0] ?? 0) - (before.shared.center[0] ?? 0)).toBeLessThan(0);
  expect(after.shared.center[2]).toBeCloseTo(before.shared.center[2] ?? 0, 6);
  // Wheel-zoom in Top changes the shared scale but not the iso view's.
  const top = await frames(page).nth(0).boundingBox();
  if (!top) throw new Error("no top view");
  await page.mouse.move(top.x + top.width / 2, top.y + top.height / 2);
  await page.mouse.wheel(0, -300);
  const zoomed = await state(page);
  expect(zoomed.shared.unitsPerPx).toBeLessThan(after.shared.unitsPerPx);
  expect(zoomed.views[1]?.unitsPerPx).toBeCloseTo(after.views[1]?.unitsPerPx ?? 0, 9);
  // Zoom to fit restores the fit.
  await page.keyboard.press("z");
  await expect
    .poll(async () => (await state(page)).shared.unitsPerPx)
    .toBeCloseTo(before.shared.unitsPerPx, 6);
});

test("the View menu and keys change the active viewport, animated; the view cube's menu sets any view [VIEW-02]", async ({
  page,
}) => {
  const top = await frames(page).nth(0).boundingBox();
  if (!top) throw new Error("no top view");
  await page.mouse.move(top.x + 50, top.y + 50);
  await page.mouse.click(top.x + 50, top.y + 50, { button: "middle" });
  await page.getByRole("menuitem", { name: "View", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Bottom/ }).click();
  await expect(frames(page).nth(0)).toHaveAttribute("data-view", "bottom");
  await page.mouse.move(top.x + 50, top.y + 50);
  await page.keyboard.press("l");
  await expect(frames(page).nth(0)).toHaveAttribute("data-view", "left");
  await viewMenu(page, 3, "Back");
  await expect(frames(page).nth(3)).toHaveAttribute("data-view", "back");
});

test("an orbited iso view becomes Orbit, keeps its zoom, and the cube's menu snaps it back [INPUT-04]", async ({
  page,
}) => {
  const before = (await state(page)).views[1];
  const iso = await frames(page).nth(1).boundingBox();
  if (!iso || !before) throw new Error("no iso view");
  const x = iso.x + iso.width / 2;
  const y = iso.y + iso.height / 2;
  await page.mouse.move(x, y);
  await page.keyboard.down("Alt");
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(x + 80, y + 30, { steps: 5 });
  await page.mouse.up({ button: "middle" });
  await page.keyboard.up("Alt");
  await expect(frames(page).nth(1)).toHaveAttribute("data-view", "free");
  const orbited = (await state(page)).views[1];
  expect(orbited?.unitsPerPx).toBeCloseTo(before.unitsPerPx, 6);
  expect(orbited?.q).not.toEqual(before.q);
  // Iso is a choice again, and brings back the isometric camera.
  await viewMenu(page, 1, "Iso");
  await expect(frames(page).nth(1)).toHaveAttribute("data-view", "iso");
  await expect
    .poll(async () => (await state(page)).views[1]?.q.map((v) => Math.round(v * 1e4) / 1e4))
    .toEqual(before.q.map((v) => Math.round(v * 1e4) / 1e4));
});

test("zoom to selection frames the selected parts [VIEW-01]", async ({ page }) => {
  await page
    .getByRole("list", { name: "Parts" })
    .getByRole("button", { name: "Shelf", exact: true })
    .click();
  await page.locator("body").press("Shift+Z");
  const s = await state(page);
  expect(s.shared.center[0]).toBeCloseTo(10, 6);
  expect(s.shared.center[1]).toBeCloseTo(8, 6);
  expect(s.shared.center[2]).toBeCloseTo(6 + 23 / 64, 6);
});
