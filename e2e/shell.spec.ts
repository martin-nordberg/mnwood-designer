import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 900 } });

test("the shell lays out every region at the minimum size and above", async ({ page }) => {
  await page.goto("/");
  for (const sel of [
    ".shell-menubar",
    ".shell-toolbar",
    ".shell-left",
    ".shell-center",
    ".shell-right",
    ".shell-status",
  ])
    await expect(page.locator(sel)).toBeVisible();
  const shell = await page.locator(".shell").boundingBox();
  expect(shell?.width).toBeGreaterThanOrEqual(1280);
  // Below 1280 × 800 the window scrolls rather than squeezing the layout [UI-10].
  await page.setViewportSize({ width: 1000, height: 600 });
  const small = await page.locator(".shell").boundingBox();
  expect(small?.width).toBe(1280);
  expect(small?.height).toBe(800);
});

test("pane sizes and collapsed state persist across reloads", async ({ page }) => {
  await page.goto("/");
  const left = page.locator(".shell-left");
  const before = (await left.boundingBox())?.width ?? 0;
  const splitter = page.getByRole("separator", { name: "Parts pane" });
  const box = await splitter.boundingBox();
  if (!box) throw new Error("no splitter");
  await page.mouse.move(box.x + 2, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + 82, box.y + 100, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await left.boundingBox())?.width ?? 0).toBeCloseTo(before + 80, 0);

  await page.getByRole("separator", { name: "Properties pane" }).dblclick();
  await expect(page.locator(".shell-right")).toHaveClass(/closed/);

  await page.waitForTimeout(500); // prefs are saved after 300 ms
  await page.reload();
  await expect
    .poll(async () => (await page.locator(".shell-left").boundingBox())?.width ?? 0)
    .toBeCloseTo(before + 80, 0);
  await expect(page.locator(".shell-right")).toHaveClass(/closed/);
});
