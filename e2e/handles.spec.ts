import { expect, type Locator, type Page, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

async function shelf(page: Page) {
  return page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const w = (window as any).__mnwd;
    const m = w.session.store.current();
    const insts = Object.values(m.instances) as { id: string; defId: string; name: string }[];
    const inst = insts.find((i) => i.name === "Shelf") as { id: string; defId: string };
    return {
      shape: m.definitions[inst.defId].shape,
      box: w.boxOf(inst.id),
      undo: w.session.store.history().labels.at(-1),
    };
  });
}

async function center(l: Locator) {
  const b = await l.boundingBox();
  if (!b) throw new Error("not visible");
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

async function dragBy(page: Page, from: { x: number; y: number }, dx: number, dy: number) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 3 });
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 3 });
}

test.beforeEach(async ({ page }) => {
  await page.goto("/?demo=table&e2e&select=Shelf");
  await page.waitForFunction(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    return ((window as any).__mnwd?.scene?.objects.size ?? 0) === 8;
  });
});

test("stretch arrows keep the opposite face and snap flush with other parts; one undo step [SEL-14, SEL-16]", async ({
  page,
}) => {
  const front = page.locator('.viewport-frame[data-view="front"]');
  const handle = front.locator('[data-handle="stretch:L+"] circle');
  await expect(handle).toBeVisible();
  const before = await shelf(page);
  const upp = await page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const r = (window as any).__mnwd.renderer;
    return r.frameOf(r.getViewports().find((v: { kind: string }) => v.kind === "front")).unitsPerPx;
  });
  // Drag 2 inches outward (+X): the end (x 18.25 → 20.25) lands near the legs' outside faces
  // (x 20) and snaps flush with them, with a guide.
  await dragBy(page, await center(handle), 2 / upp, 0);
  await expect(page.locator(".status-prompt")).toContainText("Length");
  await expect(page.locator(".snap-guide").first()).toBeAttached();
  await page.mouse.up();
  const after = await shelf(page);
  expect(after.shape.length).toBeCloseTo(before.shape.length + 1.75, 6);
  expect(after.box.min[0]).toBe(before.box.min[0]);
  expect(after.undo).toBe("Stretch Shelf");
  await page.keyboard.press("Control+z");
  await expect
    .poll(async () => (await shelf(page)).shape.length)
    .toBeCloseTo(before.shape.length, 6);
});

test("move arrows and exact entry; Escape cancels a handle drag [SEL-15]", async ({ page }) => {
  const front = page.locator('.viewport-frame[data-view="front"]');
  const before = await shelf(page);
  // Z arrow (blue) up, then type an exact distance.
  await dragBy(page, await center(front.locator('[data-handle="move:2"] polygon')), 0, -30);
  await page.keyboard.type("4");
  await expect(page.getByRole("textbox", { name: "Exact Z distance" })).toHaveValue("4");
  await page.keyboard.press("Enter");
  await page.mouse.up();
  expect((await shelf(page)).box.min[2]).toBeCloseTo(before.box.min[2] + 4, 6);
  // A drag abandoned with Escape changes nothing.
  await dragBy(page, await center(front.locator('[data-handle="move:0"] polygon')), 60, 0);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect((await shelf(page)).box.min[0]).toBe(before.box.min[0]);
});

test("the ring in the Top view turns the part about Z in 15° steps [PART-11]", async ({ page }) => {
  const top = page.locator('.viewport-frame[data-view="top"]');
  const ring = top.locator('[data-handle="rotate"]');
  const b = await ring.boundingBox();
  if (!b) throw new Error("no ring");
  const c = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  const r = b.width / 2;
  // From the right of the ring, a quarter turn counter-clockwise (screen), passing over the top.
  await page.mouse.move(c.x + r, c.y);
  await page.mouse.down();
  for (const deg of [15, 35, 55, 75, 88]) {
    const a = (deg * Math.PI) / 180;
    await page.mouse.move(c.x + r * Math.cos(a), c.y - r * Math.sin(a), { steps: 2 });
  }
  await expect(page.locator(".status-prompt")).toContainText("Rotate 90°");
  await page.mouse.up();
  const s = await shelf(page);
  // The 16.5″-long shelf now runs along Y.
  expect(s.box.max[1] - s.box.min[1]).toBeCloseTo(s.shape.length, 3);
});

test("a move stops flush against the part it meets; a typed value goes through [COLL-02, COLL-03, SEL-17]", async ({
  page,
}) => {
  await page.goto("/?demo=table&e2e&select=Front%20apron");
  await page.waitForFunction(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    return ((window as any).__mnwd?.scene?.objects.size ?? 0) === 8;
  });
  const apron = () =>
    page.evaluate(() => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook
      const w = (window as any).__mnwd;
      return w.boxOf(w.session.selection.instances()[0]);
    });
  // In the Top view, drag the Y arrow far toward the back.
  const top = page.locator('.viewport-frame[data-view="top"]');
  await dragBy(page, await center(top.locator('[data-handle="move:1"] polygon')), 0, -250);
  await expect(page.locator(".status-prompt")).toContainText("stopped by another part");
  await page.mouse.up();
  expect((await apron()).max[1]).toBeCloseTo(15.25, 6); // flush with the back apron (y 15.25..16)
  // Typed: accepted even though it overlaps.
  await page.keyboard.press("Control+z");
  await dragBy(page, await center(top.locator('[data-handle="move:1"] polygon')), 0, -30);
  await page.keyboard.type("15");
  await page.keyboard.press("Enter");
  await page.mouse.up();
  expect((await apron()).max[1]).toBeCloseTo(15.75, 6); // 0.75 + 15, into the back apron
});
