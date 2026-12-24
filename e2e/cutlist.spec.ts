import { expect, type Page, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

async function demo(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.showSaveFilePicker = async () =>
      (await navigator.storage.getDirectory()).getFileHandle("cut.csv", { create: true });
    w.__printed = [];
    window.print = () => {
      (w.__printed as string[]).push(
        `${document.body.classList.contains("printing-cutlist")}|${document.querySelector(".cutlist-print h1")?.textContent ?? ""}|${document.querySelectorAll(".cutlist-print tbody tr").length}`,
      );
    };
  });
  await page.goto("/?demo=table&e2e");
  await page.waitForFunction(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    return ((window as any).__mnwd?.scene?.objects.size ?? 0) === 8;
  });
}

test("the cut list: grouped rows, CSV export, print view [OUT-11, DUP-12]", async ({ page }) => {
  await demo(page);
  await page.getByRole("menuitem", { name: "Tools" }).click();
  await page.getByRole("menuitem", { name: "Cut list…" }).click();
  const dialog = page.getByRole("dialog", { name: "Cut list" });
  const rows = dialog.locator(".cutlist-table tbody tr");
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(1)).toContainText("Leg");
  await expect(rows.nth(1).locator(".num")).toHaveText("4");
  await expect(rows.nth(1).locator(".size")).toHaveText("27 1/4 × 1 3/4 × 1 3/4");
  await expect(dialog.locator(".cutlist-summary")).toHaveText(
    /^4 rows · 8 parts · weighs about [0-9.]+ (lb|oz)$/,
  );

  await dialog.getByRole("button", { name: "Export CSV…" }).click();
  await expect
    .poll(() =>
      page.evaluate(async () => {
        try {
          const dir = await navigator.storage.getDirectory();
          return await (await (await dir.getFileHandle("cut.csv")).getFile()).text();
        } catch {
          return "";
        }
      }),
    )
    .toContain("B,Leg,4,27 1/4,1 3/4,1 3/4,Cherry,Along length,,27.25,1.75,1.75");

  await dialog.getByRole("button", { name: "Print…" }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __printed: string[] }).__printed))
    .toEqual(["true|Side table: cut list|4"]);
  await expect(page.locator(".cutlist-print")).toHaveCount(0);
  await expect(page.locator("body")).not.toHaveClass(/printing-cutlist/);
  await dialog.getByRole("button", { name: "Close" }).click();
});

test("grain arrows: G shows them on wood parts; a selected part always shows its own [GRAIN-01]", async ({
  page,
}) => {
  await demo(page);
  const front = page.locator('.viewport-frame[data-view="front"] .grain-arrow');
  await expect(front).toHaveCount(0);
  await page.locator(".tree-name", { hasText: "Top" }).click();
  await expect(front).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(front).toHaveCount(0);
  await page.locator(".viewport-canvas").hover({ position: { x: 5, y: 5 } });
  await page.keyboard.press("g");
  await expect(front).toHaveCount(8);
  // The legs' grain runs up: a vertical arrow in the front view.
  const leg = await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const m = (window as any).__mnwd.session.store.current();
    return (Object.values(m.instances) as { id: string; name: string }[]).find(
      (i) => i.name === "Leg 1",
    )?.id;
  });
  const line = page.locator(`.viewport-frame[data-view="front"] [data-grain="${leg}"] line`);
  const [x1, x2, y1, y2] = await Promise.all(
    ["x1", "x2", "y1", "y2"].map((a) => line.getAttribute(a)),
  );
  expect(Math.abs(Number(x1) - Number(x2))).toBeLessThan(0.5);
  expect(Math.abs(Number(y1) - Number(y2))).toBeGreaterThan(40);
  await page.keyboard.press("g");
  await expect(front).toHaveCount(0);
});
