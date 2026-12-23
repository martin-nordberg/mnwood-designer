import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

test("a typed move into other parts is flagged: problems, red overlap, Check model [COLL-01, COLL-03, COLL-10]", async ({
  page,
}) => {
  await page.goto("/?demo=table&e2e&select=Top");
  await page.waitForFunction(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    return ((window as any).__mnwd?.scene?.objects.size ?? 0) === 8;
  });
  await expect(page.locator(".problems-title .badge.ok")).toHaveText("0");
  const z = page.locator(".shell-right").getByRole("textbox", { name: "Position Z", exact: true });
  await z.fill("27");
  await z.press("Enter");
  // The top now sits a quarter inch into the four legs and two aprons.
  await expect(page.locator(".problems-title .badge.error")).toHaveText("6");
  const red = () =>
    page.evaluate(() => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook
      const r = (window as any).__mnwd.renderer;
      return (
        r.overlay.children.find((c: { name: string }) => c.name === "overlaps")?.children.length ??
        0
      );
    });
  await expect.poll(red).toBe(6);
  await page.getByRole("menuitem", { name: "Tools" }).click();
  await page.getByRole("menuitem", { name: "Check model" }).click();
  await expect(page.getByText("6 overlapping pairs")).toBeVisible();
  await expect(page.locator(".problem", { hasText: "Leg 1 and Top overlap" })).toBeVisible();
  // Undo clears them.
  await page.keyboard.press("Control+z");
  await expect(page.locator(".problems-title .badge.ok")).toHaveText("0");
  await expect.poll(red).toBe(0);
});

test("sketch mode turns prevention off and shows in the status bar and toolbar [COLL-07]", async ({
  page,
}) => {
  await page.goto("/?demo=table&e2e&select=Top");
  const button = page.getByRole("button", { name: "Sketch mode" });
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".status-flag", { hasText: "Sketch mode" })).toBeVisible();
  // With prevention off, the arrows go down into the legs.
  const p = page.locator(".shell-right");
  await p.getByRole("button", { name: "Decrease Position Z" }).click();
  await expect(p.getByRole("textbox", { name: "Position Z", exact: true })).not.toHaveValue(
    "27 1/4",
  );
});
