import { expect, type Page, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

async function frontPoint(page: Page, p: [number, number, number]) {
  await page.waitForFunction(() => {
    const w = window as unknown as { __mnwd?: { scene?: { objects: Map<string, unknown> } } };
    return (w.__mnwd?.scene?.objects.size ?? 0) === 8;
  });
  const canvas = await page.locator(".viewport-canvas").boundingBox();
  const s = await page.evaluate((p) => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const r = (window as any).__mnwd.renderer;
    const vp = r.getViewports().find((v: { kind: string }) => v.kind === "front");
    return r.toScreen(vp, new r.world.position.constructor(...p));
  }, p);
  return { x: (canvas?.x ?? 0) + s.x, y: (canvas?.y ?? 0) + s.y };
}

test("right-click on a part selects it and offers part actions; Hide hides it [INPUT-06]", async ({
  page,
}) => {
  await page.goto("/?demo=table&e2e");
  const p = await frontPoint(page, [10, 0, 6.3]);
  await page.mouse.click(p.x, p.y, { button: "right" });
  const menu = page.getByRole("menu", { name: "Context menu" });
  await expect(menu).toBeVisible();
  await expect(
    page.locator(".shell-right").getByRole("combobox", { name: "Part name" }),
  ).toHaveValue("Shelf");
  await menu.getByRole("menuitem", { name: "Hide" }).click();
  await expect(menu).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Show Shelf" })).toBeVisible();
  // Empty space offers view actions; Show all brings the shelf back.
  const empty = await frontPoint(page, [10, 0, 15]);
  await page.mouse.click(empty.x, empty.y, { button: "right" });
  await page
    .getByRole("menu", { name: "Context menu" })
    .getByRole("menuitem", { name: "Show all parts" })
    .click();
  await expect(page.getByRole("button", { name: "Hide Shelf" })).toBeVisible();
});

test("a pen held still opens the context menu; Escape closes it [INPUT-14]", async ({ page }) => {
  await page.goto("/?demo=table&e2e");
  const p = await frontPoint(page, [10, 0, 25]);
  await page.evaluate(({ x, y }) => {
    const canvas = document.querySelector(".viewport-canvas") as HTMLCanvasElement;
    const init = {
      clientX: x,
      clientY: y,
      pointerType: "pen",
      pointerId: 7,
      button: 0,
      buttons: 1,
      bubbles: true,
      pressure: 0.5,
    };
    canvas.dispatchEvent(new PointerEvent("pointerdown", init));
  }, p);
  const menu = page.getByRole("menu", { name: "Context menu" });
  await expect(menu).toBeVisible();
  await expect(
    page.locator(".shell-right").getByRole("combobox", { name: "Part name" }),
  ).toHaveValue("Front apron");
  await page.evaluate(({ x, y }) => {
    const canvas = document.querySelector(".viewport-canvas") as HTMLCanvasElement;
    canvas.dispatchEvent(
      new PointerEvent("pointerup", {
        clientX: x,
        clientY: y,
        pointerType: "pen",
        pointerId: 7,
        button: 0,
        bubbles: true,
      }),
    );
  }, p);
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
});
