import { expect, type Page, test } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 1000 } });

async function ready(page: Page) {
  await page.waitForFunction(() => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    return ((window as any).__mnwd?.scene?.objects.size ?? 0) === 8;
  });
}

test("auto dimensions in the standard views only; D hides them all [DIM-01, DIM-02, DIM-06]", async ({
  page,
}) => {
  await page.goto("/?demo=table&e2e");
  await ready(page);
  const front = page.locator('.viewport-frame[data-view="front"] .dimensions');
  const iso = page.locator('.viewport-frame[data-view="iso"] .dimensions');
  // The top spans the whole width, so its length stands for the overall width.
  await expect(front.locator('[data-dim^="overall:x"]')).toHaveCount(0);
  await expect(front.locator('[data-dim^="size:"] .dim-text', { hasText: /^22$/ })).toHaveCount(1);
  await expect(front.locator('[data-dim^="overall:z"] .dim-text')).toHaveText("28");
  await expect(front.locator('[data-dim^="gap:"]').first()).toBeAttached();
  await expect(iso).toHaveCount(0);
  // Live: a size change shows at once [DIM-10].
  await page.locator(".tree-name", { hasText: "Top" }).click();
  const len = page.locator(".shell-right").getByRole("textbox", { name: "Length", exact: true });
  await len.fill("24");
  await len.press("Enter");
  await expect(front.locator('[data-dim^="size:"] .dim-text', { hasText: /^24$/ })).toHaveCount(1);
  await page.keyboard.press("Escape");
  await page.locator(".viewport-canvas").first().hover();
  await page.keyboard.press("d");
  await expect(page.locator(".dimensions")).toHaveCount(0);
  await page.keyboard.press("d");
  await expect(front).toBeAttached();
});

test("drag a dimension (kept), delete one (stays deleted), restore them [DIM-03, DIM-07, DIM-08]", async ({
  page,
}) => {
  await page.goto("/?demo=table&e2e");
  await ready(page);
  const front = page.locator('.viewport-frame[data-view="front"]');
  const overall = front.locator('[data-dim^="overall:z"]');
  const text = overall.locator(".dim-text");
  const before = await text.boundingBox();
  if (!before) throw new Error("no dimension");
  // Drag the overall height (on the right) further right, 30 px.
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width / 2 + 15, before.y + before.height / 2, {
    steps: 3,
  });
  await page.mouse.move(before.x + before.width / 2 + 30, before.y + before.height / 2, {
    steps: 3,
  });
  await page.mouse.up();
  const after = await text.boundingBox();
  expect((after?.x ?? 0) - before.x).toBeGreaterThan(25);
  const stored = () =>
    page.evaluate(() => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook
      return (window as any).__mnwd.session.store.current().dimensions.overrides;
    });
  expect(Object.keys(await stored())).toEqual(["overall:z:front"]);
  // Click the legs' height and delete it.
  const legs = front.locator('[data-dim^="size:"]:has(.dim-text:text-is("27 1/4"))');
  const hb = await legs.locator(".dim-text").boundingBox();
  if (!hb) throw new Error("no leg height dimension");
  await page.mouse.click(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await expect(legs).toHaveClass(/selected/);
  await page.keyboard.press("Delete");
  await expect(legs).toHaveCount(0);
  // Parts weren't touched.
  expect(
    await page.evaluate(() => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook
      return Object.keys((window as any).__mnwd.session.store.current().instances).length;
    }),
  ).toBe(8);
  await page.getByRole("menuitem", { name: "View", exact: true }).click();
  await page.getByRole("menuitem", { name: "Restore auto dimensions" }).click();
  await expect(legs).toHaveCount(1);
  expect(await stored()).toEqual({});
});

test("double-click a dimension and type: the model changes; bad input says why [DIM-09]", async ({
  page,
}) => {
  await page.goto("/?demo=table&e2e");
  await ready(page);
  const front = page.locator('.viewport-frame[data-view="front"]');
  const dbl = async (sel: string) => {
    const b = await front.locator(`${sel} .dim-text`).first().boundingBox();
    if (!b) throw new Error(`no ${sel}`);
    await page.mouse.dblclick(b.x + b.width / 2, b.y + b.height / 2);
  };
  // The legs' height (27 1/4) → 30.
  await dbl('[data-dim^="size:"][data-dim$=":L:front"]:has(.dim-text:text-is("27 1/4"))');
  const input = page.getByRole("textbox", { name: "Dimension value" });
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("27 1/4");
  await input.fill("abc");
  await input.press("Enter");
  await expect(page.locator(".dim-error")).toBeVisible();
  await input.fill("30");
  await input.press("Enter");
  await expect(input).toHaveCount(0);
  await expect(front.locator(".dim-text", { hasText: /^30$/ }).first()).toBeAttached();
  const box = (name: string) =>
    page.evaluate((n) => {
      // biome-ignore lint/suspicious/noExplicitAny: test hook
      const w = (window as any).__mnwd;
      const m = w.session.store.current();
      const i = Object.values(m.instances).find((x: any) => x.name === n) as { id: string };
      return w.boxOf(i.id);
    }, name);
  expect((await box("Leg 3")).max[2]).toBeCloseTo(30, 3);
  // The gap from the shelf up to the front apron → 12: the apron moves.
  await dbl('[data-dim^="gap:"][data-dim$=":z:front"]');
  await input.fill("12");
  await input.press("Enter");
  expect((await box("Front apron")).min[2]).toBeCloseTo(6 + 23 / 32 + 12, 3);
  // Escape leaves without a change.
  await dbl('[data-dim^="gap:"][data-dim$=":z:front"]');
  await input.fill("2");
  await input.press("Escape");
  await expect(input).toHaveCount(0);
  expect((await box("Front apron")).min[2]).toBeCloseTo(6 + 23 / 32 + 12, 3);
});

test("a panned view's dimensions stay inside it, not over the next view", async ({ page }) => {
  await page.goto("/?demo=table&e2e");
  await ready(page);
  // Quad: Front bottom left, Right beside it. Panning Front sideways moves Top with it (they
  // share X) but not Right, which shares only Z.
  const front = page.locator('.viewport-frame[data-view="front"]');
  const right = page.locator('.viewport-frame[data-view="right"]');
  const width = page.locator(
    '.viewport-frame[data-view="front"] [data-dim^="overall:z"] .dim-text',
  );
  await expect(width).toHaveText("28");
  const fb = await front.boundingBox();
  const clip = await right.boundingBox();
  if (!fb || !clip) throw new Error("no quad layout");
  await page.waitForTimeout(300);
  const before = await page.screenshot({ clip, animations: "disabled" });
  await page.evaluate((dx) => {
    // biome-ignore lint/suspicious/noExplicitAny: test hook
    const r = (window as any).__mnwd.renderer;
    r.pan(
      r.getViewports().find((v: { kind: string }) => v.kind === "front"),
      dx,
      0,
    );
  }, fb.width * 0.7);
  // Front's overall height is now drawn past its right edge, where Right is...
  await expect.poll(async () => ((await width.boundingBox())?.x ?? 0) > fb.x + fb.width).toBe(true);
  await page.waitForTimeout(300);
  // ...but none of it shows there.
  expect((await page.screenshot({ clip, animations: "disabled" })).equals(before)).toBe(true);
});
