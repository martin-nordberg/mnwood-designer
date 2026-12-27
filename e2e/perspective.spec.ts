import { expect, type Page, test } from "@playwright/test";

// Perspective views [VIEW-01]: the view cube's menu, P, [ and ], Ctrl+Shift+middle-drag
// [INPUT-17, INPUT-20].

test.use({ viewport: { width: 1400, height: 900 } });

interface ViewState {
  views: { kind: string; perspective: boolean; distance: number; unitsPerPx: number }[];
}

const state = (page: Page): Promise<ViewState> =>
  // biome-ignore lint/suspicious/noExplicitAny: test hook
  page.evaluate(() => (window as any).__mnwd.renderer.viewState());

/** The iso view of the quad layout (bottom left). */
const iso = (page: Page) =>
  page.locator('.viewport-frame[data-view="iso"], .viewport-frame[data-view="free"]');

async function cubeMenu(page: Page) {
  await iso(page).locator(".view-cube .view-cube-face").last().click({ button: "right" });
  return page.getByRole("menu", { name: "Context menu" });
}

test.beforeEach(async ({ page }) => {
  await page.goto("/?e2e&demo=table");
  // biome-ignore lint/suspicious/noExplicitAny: test hook
  await page.waitForFunction(() => ((window as any).__mnwd?.scene?.objects.size ?? 0) > 0);
});

test("the view cube's menu turns perspective on and picks a viewing distance", async ({ page }) => {
  const id = (await state(page)).views.findIndex((v) => v.kind === "iso");
  let menu = await cubeMenu(page);
  const persp = menu.getByRole("menuitemcheckbox", { name: /Perspective/ });
  await expect(persp).toHaveAttribute("aria-checked", "false");
  await expect(menu.getByText("Viewing distance")).toHaveCount(0);
  await persp.click();
  let s = await state(page);
  expect(s.views[id]?.perspective).toBe(true);
  expect(s.views[id]?.distance).toBe(2.5);
  const camera = await page.evaluate(
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    (i) => (window as any).__mnwd.renderer.getViewports()[i].camera.type,
    id,
  );
  expect(camera).toBe("PerspectiveCamera");

  menu = await cubeMenu(page);
  await expect(menu.getByRole("menuitemcheckbox", { name: /Perspective/ })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(menu.getByRole("menuitemradio")).toHaveText([
    "Close up",
    "✓At the bench",
    "Across the room",
  ]);
  const before = s.views[id]?.unitsPerPx;
  await menu.getByRole("menuitemradio", { name: "Close up" }).click();
  s = await state(page);
  expect(s.views[id]?.distance).toBe(1);
  // A dolly zoom: the center plane keeps its size.
  expect(s.views[id]?.unitsPerPx).toBe(before);

  // Standard views stay orthographic, and Perspective there turns the view to iso.
  expect(
    s.views.filter((v) => v.kind !== "iso" && v.kind !== "free").every((v) => !v.perspective),
  ).toBe(true);
  const frontId = s.views.findIndex((v) => v.kind === "front");
  const front = page.locator('.viewport-frame[data-view="front"]');
  await front.locator(".view-cube .view-cube-face").last().click({ button: "right" });
  await page
    .getByRole("menu", { name: "Context menu" })
    .getByRole("menuitemcheckbox", { name: /Perspective/ })
    .click();
  s = await state(page);
  expect(s.views[frontId]?.kind).toBe("iso");
  expect(s.views[frontId]?.perspective).toBe(true);
});

test("P toggles perspective in the active view; [ and ] step closer and farther", async ({
  page,
}) => {
  const id = (await state(page)).views.findIndex((v) => v.kind === "iso");
  const box = await iso(page).boundingBox();
  if (!box) throw new Error("no view");
  await page.mouse.move(box.x + 40, box.y + 40);
  // Not in perspective: nothing to step.
  await page.keyboard.press("]");
  expect((await state(page)).views[id]?.distance).toBe(2.5);
  await page.keyboard.press("p");
  expect((await state(page)).views[id]?.perspective).toBe(true);
  await page.keyboard.press("[");
  expect((await state(page)).views[id]?.distance).toBeCloseTo(2.5 / Math.SQRT2);
  await page.keyboard.press("]");
  await page.keyboard.press("]");
  expect((await state(page)).views[id]?.distance).toBeCloseTo(2.5 * Math.SQRT2);
  // The View menu has them too.
  await page.getByRole("menuitem", { name: "View", exact: true }).click();
  const view = page.getByRole("menu", { name: "View" });
  await expect(view.getByRole("menuitemcheckbox", { name: /Perspective/ })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await view.getByRole("menuitem", { name: /^Closer/ }).click();
  expect((await state(page)).views[id]?.distance).toBeCloseTo(2.5);
  await page.mouse.move(box.x + 40, box.y + 40);
  await page.keyboard.press("p");
  expect((await state(page)).views[id]?.perspective).toBe(false);
});

/** Ctrl+Shift+middle-drag `dy` px in the iso view, by mouse or (with `pressure`) pen. */
async function distanceDrag(page: Page, dy: number, pressure?: number) {
  const box = await iso(page).boundingBox();
  if (!box) throw new Error("no view");
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const cdp = await page.context().newCDPSession(page);
  const send = (
    type: "mouseMoved" | "mousePressed" | "mouseReleased",
    py: number,
    buttons: number,
  ) =>
    cdp.send("Input.dispatchMouseEvent", {
      type,
      x,
      y: py,
      button: "middle",
      buttons,
      clickCount: 1,
      modifiers: 2 | 8, // Ctrl + Shift
      ...(pressure !== undefined ? { pointerType: "pen" as const, force: pressure } : {}),
    });
  await send("mouseMoved", y, 0);
  await send("mousePressed", y, 4);
  for (let i = 1; i <= 10; i++) await send("mouseMoved", y + (dy * i) / 10, 4);
  await send("mouseReleased", y + dy, 0);
}

test("Ctrl+Shift+middle-drag: up comes closer in perspective, light pen pressure finer; zoom when orthographic", async ({
  page,
}) => {
  const id = (await state(page)).views.findIndex((v) => v.kind === "iso");
  const upp0 = (await state(page)).views[id]?.unitsPerPx ?? 0;
  // Orthographic: it zooms (up = out).
  await distanceDrag(page, -50);
  let s = await state(page);
  expect(s.views[id]?.unitsPerPx).toBeGreaterThan(upp0);
  expect(s.views[id]?.distance).toBe(2.5);

  const box = await iso(page).boundingBox();
  if (!box) throw new Error("no view");
  await page.mouse.move(box.x + 40, box.y + 40);
  await page.keyboard.press("p");
  const upp1 = (await state(page)).views[id]?.unitsPerPx;
  await distanceDrag(page, -50);
  s = await state(page);
  const mouse = s.views[id]?.distance ?? 0;
  expect(mouse).toBeLessThan(2.5);
  expect(s.views[id]?.unitsPerPx).toBe(upp1); // no zoom
  await distanceDrag(page, 50);
  expect((await state(page)).views[id]?.distance).toBeCloseTo(2.5);

  // Pen pressure, once turned on: a light touch moves a quarter as far.
  await page.evaluate(() =>
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    (window as any).__mnwd.session.prefs.update((p: { pressureFine: boolean }) => {
      p.pressureFine = true;
    }),
  );
  await distanceDrag(page, -50, 0.1);
  const light = (await state(page)).views[id]?.distance ?? 0;
  expect(Math.log(2.5 / light)).toBeCloseTo(Math.log(2.5 / mouse) / 4, 3);
});

test("clicking selects the part under the pen in a perspective view", async ({ page }) => {
  const box = await iso(page).boundingBox();
  if (!box) throw new Error("no view");
  await page.mouse.move(box.x + 40, box.y + 40);
  await page.keyboard.press("p");
  await page.keyboard.press("[");
  await page.keyboard.press("[");
  // Just under the middle of the table top, where the perspective camera draws it.
  const at = await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const r = (window as any).__mnwd.renderer;
    const vp = r.getViewports().find((v: { kind: string }) => v.kind === "iso");
    const b = r.bounds();
    const p = b.getCenter(r.overlay.position.clone());
    p.z = b.max.z - 0.1;
    return { screen: r.toScreen(vp, p), camera: vp.camera.type };
  });
  expect(at.camera).toBe("PerspectiveCamera");
  const canvas = await page.locator(".viewport-canvas").boundingBox();
  if (!canvas) throw new Error("no canvas");
  await page.mouse.click(canvas.x + at.screen.x, canvas.y + at.screen.y);
  const picked: string[] = await page.evaluate(
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    () => (window as any).__mnwd.session.selection.instances(),
  );
  expect(picked.length).toBe(1);
  const name = await page.evaluate(
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    (id) => (window as any).__mnwd.session.store.current().instances[id].name,
    picked[0] ?? "",
  );
  expect(name).toBe("Top");
});
