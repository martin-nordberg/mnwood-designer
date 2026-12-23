import { expect, type Page, test } from "@playwright/test";

type State = {
  shared: { center: number[]; unitsPerPx: number };
  views: { kind: string; q: number[] }[];
};
const state = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __viewportHost: { debugState(): State } }).__viewportHost.debugState(),
  );

async function open(page: Page) {
  await page.goto("/?spike=viewport");
  await expect(page.locator(".viewport-area[data-ready=true]")).toBeVisible({ timeout: 15_000 });
  const box = await page.getByTestId("viewport-canvas").boundingBox();
  if (!box) throw new Error("no canvas");
  // Quad layout: top-left = top, top-right = iso, bottom-left = front, bottom-right = right.
  return {
    front: { x: box.x + box.width * 0.25, y: box.y + box.height * 0.75 },
    top: { x: box.x + box.width * 0.25, y: box.y + box.height * 0.25 },
    iso: { x: box.x + box.width * 0.75, y: box.y + box.height * 0.25 },
  };
}

test("middle-drag pans the shared frame of the standard views", async ({ page }) => {
  const p = await open(page);
  const before = await state(page);
  await page.mouse.move(p.front.x, p.front.y);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(p.front.x + 60, p.front.y, { steps: 5 });
  await page.mouse.up({ button: "middle" });
  const after = await state(page);
  // Front view pans along X only; Y (depth) is untouched so the top view stays aligned.
  expect(after.shared.center[0]).toBeLessThan(before.shared.center[0] ?? 0);
  expect(after.shared.center[1]).toBeCloseTo(before.shared.center[1] ?? 0, 9);
});

test("Ctrl+middle drag up zooms out; wheel zooms", async ({ page }) => {
  const p = await open(page);
  const s0 = await state(page);
  await page.mouse.move(p.front.x, p.front.y);
  await page.keyboard.down("Control");
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(p.front.x, p.front.y - 80, { steps: 5 });
  await page.mouse.up({ button: "middle" });
  await page.keyboard.up("Control");
  const s1 = await state(page);
  expect(s1.shared.unitsPerPx).toBeGreaterThan(s0.shared.unitsPerPx);
  await page.mouse.wheel(0, -300);
  await expect
    .poll(async () => (await state(page)).shared.unitsPerPx)
    .toBeLessThan(s1.shared.unitsPerPx);
});

test("Alt+middle drag orbits and turns a standard view into a free view", async ({ page }) => {
  const p = await open(page);
  await page.mouse.move(p.front.x, p.front.y);
  await page.keyboard.down("Alt");
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(p.front.x + 80, p.front.y + 30, { steps: 5 });
  await page.mouse.up({ button: "middle" });
  await page.keyboard.up("Alt");
  const s = await state(page);
  expect(s.views.map((v) => v.kind)).toEqual(["top", "iso", "free", "right"]);
  // Pressing F with the pointer over it snaps it back to the front view.
  await page.keyboard.press("f");
  await expect.poll(async () => (await state(page)).views[2]?.kind).toBe("front");
});

test("context menu and middle-click defaults are suppressed on the canvas", async ({ page }) => {
  const p = await open(page);
  const prevented = await page.evaluate(({ x, y }) => {
    const canvas = document.querySelector("canvas") as HTMLCanvasElement;
    const opts = { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 1 };
    const ctx = new MouseEvent("contextmenu", { ...opts, button: 2 });
    const down = new MouseEvent("mousedown", opts);
    const aux = new MouseEvent("auxclick", opts);
    canvas.dispatchEvent(ctx);
    canvas.dispatchEvent(down);
    canvas.dispatchEvent(aux);
    return [ctx.defaultPrevented, down.defaultPrevented, aux.defaultPrevented];
  }, p.front);
  expect(prevented).toEqual([true, true, true]);
});

test("a hovering pen picks parts through the BVH, and a tap selects", async ({ page }) => {
  const p = await open(page);
  // Sweep a hovering pen across the iso view until it finds a part.
  const found = await page.evaluate(async ({ x, y }) => {
    const canvas = document.querySelector("canvas") as HTMLCanvasElement;
    const hover = document.querySelector("[data-testid=hover]") as HTMLElement;
    for (let dx = -120; dx <= 120; dx += 8) {
      for (let dy = -120; dy <= 120; dy += 8) {
        const e = {
          bubbles: true,
          clientX: x + dx,
          clientY: y + dy,
          pointerType: "pen",
          pressure: 0,
          buttons: 0,
        };
        canvas.dispatchEvent(new PointerEvent("pointerenter", e));
        canvas.dispatchEvent(new PointerEvent("pointermove", e));
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        if (!hover.textContent?.includes("—"))
          return { x: x + dx, y: y + dy, text: hover.textContent };
      }
    }
    return undefined;
  }, p.iso);
  expect(found?.text).toMatch(/Hover: (Leg|Front apron|Side apron) · /);
  await expect(page.getByTestId("status")).toContainText("Pointer: pen");
  if (!found) return;
  await page.mouse.click(found.x, found.y);
  await expect(page.getByTestId("selected")).not.toContainText("—");
});
