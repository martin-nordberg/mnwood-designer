import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

test("overlays follow each viewport's camera; the origin marker shows the axes in view [§10.6]", async ({
  page,
}) => {
  await page.goto("/?demo=table&e2e");
  const front = page.locator('.viewport-frame[data-view="front"]');
  const marker = front.locator(".origin-marker");
  await expect(page.locator(".origin-marker")).toHaveCount(4);
  // Front shows X and Z, not Y (it points into the screen).
  await expect(marker.locator(".origin-label")).toHaveText(["X", "Z"]);
  await expect(page.locator('.viewport-frame[data-view="top"] .origin-label')).toHaveText([
    "X",
    "Y",
  ]);
  // The marker sits where the renderer projects the origin.
  const expected = await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const r = (window as any).__mnwd.renderer;
    const vp = r.getViewports().find((v: { kind: string }) => v.kind === "front");
    const s = r.toScreen(vp, new r.world.position.constructor(0, 0, 0));
    return `${Math.round(s.x - vp.rect.x)},${Math.round(s.y - vp.rect.y)}`;
  });
  await expect(marker).toHaveAttribute("data-origin", expected);
  // Panning moves it with the drawing.
  const before = await marker.getAttribute("data-origin");
  const box = await front.boundingBox();
  if (!box) throw new Error("no front view");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 20, { steps: 4 });
  await page.mouse.up({ button: "middle" });
  await expect.poll(() => marker.getAttribute("data-origin")).not.toBe(before);
  const [bx, by] = (before ?? "0,0").split(",").map(Number);
  const [ax, ay] = ((await marker.getAttribute("data-origin")) ?? "0,0").split(",").map(Number);
  expect((ax ?? 0) - (bx ?? 0)).toBeCloseTo(40, -1);
  expect((ay ?? 0) - (by ?? 0)).toBeCloseTo(20, -1);
});
