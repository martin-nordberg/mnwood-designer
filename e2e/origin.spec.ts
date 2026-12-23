import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

test("Set origin moves the UCS to a picked corner; coordinates count from it; Reset origin [MODEL-02, PROP-02]", async ({
  page,
}) => {
  await page.goto("/?demo=table&e2e&select=Top");
  await page.waitForFunction(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    return ((window as any).__mnwd?.scene?.objects.size ?? 0) === 8;
  });
  const z = page.locator(".shell-right").getByRole("textbox", { name: "Z" });
  await expect(z).toHaveValue("27 1/4");
  await page.getByRole("menuitem", { name: "Tools" }).click();
  await page
    .getByRole("menu", { name: "Tools" })
    .getByRole("menuitem", { name: "Set origin", exact: true })
    .click();
  await expect(page.locator(".status-prompt")).toContainText("put the origin there");
  // The top's front-right upper corner (21, -1, 28), in the Front view, slightly off.
  const canvas = await page.locator(".viewport-canvas").boundingBox();
  const s = await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const r = (window as any).__mnwd.renderer;
    const vp = r.getViewports().find((v: { kind: string }) => v.kind === "front");
    return r.toScreen(vp, new r.world.position.constructor(21, -1, 28));
  });
  const x = (canvas?.x ?? 0) + s.x - 3;
  const y = (canvas?.y ?? 0) + s.y - 2;
  await page.mouse.move(x, y);
  await page.mouse.move(x + 1, y);
  await expect(
    page.locator('.viewport-frame[data-view="front"] .snap-marker[data-snap="vertex"]'),
  ).toBeVisible();
  await page.mouse.click(x + 1, y);
  const origin = await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    return (window as any).__mnwd.session.store.current().ucsOrigin;
  });
  expect(origin[0]).toBe(21);
  expect(origin[2]).toBe(28);
  // Back to Select; the top's position now counts from its own corner.
  await expect(page.locator(".status-tool")).toHaveText("Select");
  await page.locator(".tree-name", { hasText: "Top" }).click();
  await expect(z).toHaveValue("-3/4");
  // The status bar's coordinates count from the origin too: the corner reads X 0, Z 0.
  await page.mouse.move(x + 3, y + 2);
  await expect(page.locator(".status-coords")).toContainText("Z 0");
  await page.getByRole("menuitem", { name: "Tools" }).click();
  await page
    .getByRole("menu", { name: "Tools" })
    .getByRole("menuitem", { name: "Reset origin" })
    .click();
  await expect(z).toHaveValue("27 1/4");
});
