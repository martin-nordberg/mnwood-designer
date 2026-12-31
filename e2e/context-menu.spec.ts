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

test("a pen held still never opens a menu: in a view, on the view cube or in the parts list", async ({
  page,
}) => {
  await page.goto("/?demo=table&e2e");
  const menu = page.getByRole("menu", { name: "Context menu" });
  const cdp = await page.context().newCDPSession(page);
  const hold = async (p: { x: number; y: number }) => {
    const send = (type: "mouseMoved" | "mousePressed" | "mouseReleased", buttons: number) =>
      cdp.send("Input.dispatchMouseEvent", {
        type,
        ...p,
        button: "left",
        buttons,
        clickCount: 1,
        pointerType: "pen",
        force: 0.5,
      });
    await send("mouseMoved", 0);
    await send("mousePressed", 1);
    await page.waitForTimeout(900); // it used to open after 600 ms
    await expect(menu).toHaveCount(0);
    await send("mouseReleased", 0);
    await expect(menu).toHaveCount(0);
  };
  const middle = async (selector: string) => {
    const b = await page.locator(selector).first().boundingBox();
    if (!b) throw new Error(`no ${selector}`);
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  const name = page.locator(".shell-right").getByRole("combobox", { name: "Part name" });
  // However slow, each is a plain click.
  await hold(await frontPoint(page, [10, 0, 25]));
  await expect(name).toHaveValue("Front apron");
  await hold(
    await middle('.parts-tree .tree-row[data-item="inst"]:has([title="Shelf"]) .tree-name'),
  );
  await expect(name).toHaveValue("Shelf");
  await hold(await middle('.viewport-frame[data-view="iso"] .view-cube-face[data-face="front"]'));
  await expect(page.locator('.viewport-frame[data-view="iso"]')).toHaveCount(0);
});
